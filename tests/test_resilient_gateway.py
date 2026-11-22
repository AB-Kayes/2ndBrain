from __future__ import annotations

import json
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from adapters.llm.gemini_adapter import GeminiAdapter
from adapters.llm.groq_adapter import GroqAdapter
from adapters.llm.ollama_adapter import OllamaAdapter
from adapters.llm.resilience import CircuitBreaker
from adapters.llm.resilient_gateway import ModelCandidate, ResilientLLMGateway
from config.registry import get_model_spec, get_provider_fallback_chain, list_models
from domain.errors import (
    InvalidAPIKeyError,
    LocalPrivateModeError,
    RateLimitError,
    StreamInterruptedError,
    TransientLLMError,
)
from domain.models import LLMMessage, LLMRequest, LLMResponse, StreamChunk


class StubAdapter:
    """Controllable async LLMGateway test double."""

    def __init__(
        self,
        provider: str,
        *,
        is_local: bool = False,
        complete_fn: Any = None,
        stream_fn: Any = None,
    ) -> None:
        self._provider = provider
        self._is_local = is_local
        self._complete_fn = complete_fn
        self._stream_fn = stream_fn
        self.complete_calls: list[LLMRequest] = []
        self.stream_calls: list[LLMRequest] = []

    @property
    def provider_name(self) -> str:
        return self._provider

    @property
    def is_local(self) -> bool:
        return self._is_local

    async def complete(self, request: LLMRequest) -> LLMResponse:
        self.complete_calls.append(request)
        if self._complete_fn is not None:
            return await self._complete_fn(request)
        return LLMResponse(
            content=f"reply from {self._provider}",
            provider_used=self._provider,
            model_used=request.model or "stub-model",
            is_local_only=self._is_local,
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        self.stream_calls.append(request)
        if self._stream_fn is not None:
            async for chunk in self._stream_fn(request):
                yield chunk
            return
        yield StreamChunk(
            delta=f"stream from {self._provider}",
            is_final=True,
            provider_used=self._provider,
            model_used=request.model or "stub-model",
            is_local_only=self._is_local,
        )

    async def list_available_models(self) -> list[str]:
        return []


def _sample_request(text: str = "Explain RAG") -> LLMRequest:
    return LLMRequest(
        messages=[
            LLMMessage(role="system", content="Be grounded."),
            LLMMessage(role="user", content=text),
        ],
        temperature=0.3,
        max_tokens=1500,
    )


def test_registry_separates_production_experimental_and_capabilities() -> None:
    prod_ids = {m.model_id for m in list_models(include_experimental=False)}
    all_ids = {m.model_id for m in list_models(include_experimental=True)}

    assert "openai/gpt-oss-20b" in prod_ids
    assert "openai/gpt-oss-120b" in prod_ids
    assert "gemini-3.5-flash-lite" in prod_ids
    assert "gemini-3.8-flash" in prod_ids
    assert "gemini-3.6-flash" in prod_ids
    assert "llama3.1:8b" in prod_ids
    assert "qwen/qwen3.8-27b" not in prod_ids
    assert "qwen/qwen3.8-27b" in all_ids

    # Retired legacy models must not exist in the registry
    assert "llama-3.1-8b-instant" not in all_ids
    assert "llama-3.3-70b-versatile" not in all_ids

    # Capability checks
    gemini_spec = get_model_spec("gemini", "gemini-3.5-flash-lite")
    assert gemini_spec.supports_temperature is False
    assert gemini_spec.supports_thinking_level is True
    assert gemini_spec.is_local is False

    groq_spec = get_model_spec("groq", "openai/gpt-oss-20b")
    assert groq_spec.supports_temperature is True
    assert groq_spec.supports_reasoning_effort is True

    ollama_spec = get_model_spec("ollama", "llama3.1:8b")
    assert ollama_spec.is_local is True

    # Production fallback chain never auto-enrolls experimental models
    groq_chain = [m.model_id for m in get_provider_fallback_chain("groq", "openai/gpt-oss-20b")]
    assert groq_chain == ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]


async def test_gemini_adapter_omits_temperature_and_never_fakes_network_fallback() -> None:
    captured: dict[str, Any] = {}

    class FakeGeminiModels:
        async def generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
            captured["model"] = model
            captured["contents"] = contents
            captured["config"] = config
            return SimpleNamespace(
                text="Grounded answer [1]",
                usage_metadata=SimpleNamespace(prompt_token_count=42, candidates_token_count=12),
            )

    fake_client = SimpleNamespace(aio=SimpleNamespace(models=FakeGeminiModels()))
    adapter = GeminiAdapter(api_key="test-key", client=fake_client)
    resp = await adapter.complete(_sample_request())

    assert resp.content == "Grounded answer [1]"
    assert resp.provider_used == "gemini"
    assert resp.model_used == "gemini-3.5-flash-lite"
    assert resp.is_local_only is False
    # Critical Gemini 3.x invariant: temperature must NOT be sent
    assert captured["config"].temperature is None
    assert captured["config"].system_instruction == "Be grounded."
    assert captured["config"].max_output_tokens == 1500

    # Network failure must raise TransientLLMError — NEVER return fake AutoPings text!
    class FailingGeminiModels:
        async def generate_content(self, **_kwargs: Any) -> Any:
            raise RuntimeError("ConnectError: temporary failure in name resolution")

    failing_adapter = GeminiAdapter(
        api_key="test-key",
        client=SimpleNamespace(aio=SimpleNamespace(models=FailingGeminiModels())),
    )
    with pytest.raises(TransientLLMError):
        await failing_adapter.complete(_sample_request())


async def test_groq_adapter_respects_max_tokens_and_error_classification() -> None:
    captured_kwargs: dict[str, Any] = {}

    class FakeCompletions:
        async def create(self, **kwargs: Any) -> Any:
            captured_kwargs.update(kwargs)
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="Groq reply [1]"))],
                usage=SimpleNamespace(prompt_tokens=20, completion_tokens=10),
            )

    fake_client = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))
    adapter = GroqAdapter(api_key="test-key", client=fake_client)
    req = LLMRequest(
        messages=[LLMMessage(role="user", content="Hello")],
        temperature=0.25,
        max_tokens=1600,
        json_mode=True,
    )
    resp = await adapter.complete(req)
    assert resp.content == "Groq reply [1]"
    assert captured_kwargs["max_tokens"] == 1600  # NOT capped at 800!
    assert captured_kwargs["temperature"] == 0.25
    assert captured_kwargs["response_format"] == {"type": "json_object"}

    # Error classification
    class RateLimitedCompletions:
        async def create(self, **_kwargs: Any) -> Any:
            raise RuntimeError("Error code: 429 - rate limit exceeded")

    rl_adapter = GroqAdapter(
        api_key="test-key",
        client=SimpleNamespace(chat=SimpleNamespace(completions=RateLimitedCompletions())),
    )
    with pytest.raises(RateLimitError):
        await rl_adapter.complete(req)


async def test_ollama_adapter_complete_stream_and_tags() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tags":
            return httpx.Response(
                200,
                json={"models": [{"name": "llama3.1:8b"}, {"name": "mistral:7b"}]},
            )
        body = json.loads(request.content.decode("utf-8"))
        if body.get("stream"):
            ndjson = (
                json.dumps({"message": {"content": "Local "}, "done": False})
                + "\n"
                + json.dumps({"message": {"content": "answer [1]"}, "done": True})
                + "\n"
            )
            return httpx.Response(200, content=ndjson.encode("utf-8"))
        return httpx.Response(
            200,
            json={
                "message": {"content": "Local complete [1]"},
                "prompt_eval_count": 30,
                "eval_count": 8,
            },
        )

    adapter = OllamaAdapter(
        base_url="http://127.0.0.1:11434",
        transport=httpx.MockTransport(handler),
    )
    models = await adapter.list_available_models()
    assert models == ["llama3.1:8b", "mistral:7b"]

    resp = await adapter.complete(_sample_request())
    assert resp.content == "Local complete [1]"
    assert resp.provider_used == "ollama"
    assert resp.is_local_only is True

    streamed = [chunk async for chunk in adapter.stream(_sample_request())]
    assert "".join(c.delta for c in streamed) == "Local answer [1]"
    assert all(c.is_local_only for c in streamed)


async def test_local_only_privacy_mode_blocks_cloud_fallback() -> None:
    async def fail_ollama(_req: LLMRequest) -> LLMResponse:
        raise TransientLLMError("Ollama offline")

    groq_stub = StubAdapter("groq", is_local=False)
    gemini_stub = StubAdapter("gemini", is_local=False)
    ollama_stub = StubAdapter("ollama", is_local=True, complete_fn=fail_ollama)

    gateway = ResilientLLMGateway(
        adapters_by_provider={
            "groq": groq_stub,
            "gemini": gemini_stub,
            "ollama": ollama_stub,
        },
        candidates=[
            ModelCandidate(provider="groq", model="openai/gpt-oss-20b", priority=1),
            ModelCandidate(provider="gemini", model="gemini-3.5-flash-lite", priority=2),
            ModelCandidate(
                provider="ollama",
                model="llama3.1:8b",
                priority=3,
                is_local=True,
                max_immediate_retries=0,
            ),
        ],
        privacy_mode_getter=lambda: "local_only",
    )

    with pytest.raises(LocalPrivateModeError):
        await gateway.complete(_sample_request())

    # Critical privacy assertion: neither Groq nor Gemini was EVER invoked!
    assert len(ollama_stub.complete_calls) == 1
    assert len(groq_stub.complete_calls) == 0
    assert len(gemini_stub.complete_calls) == 0


async def test_cloud_fallback_and_auth_circuit_breaker() -> None:
    async def invalid_groq(_req: LLMRequest) -> LLMResponse:
        raise InvalidAPIKeyError("401 Unauthorized")

    groq_stub = StubAdapter("groq", complete_fn=invalid_groq)
    gemini_stub = StubAdapter("gemini")
    breaker = CircuitBreaker(failure_threshold=3, cooldown_seconds=30.0)

    gateway = ResilientLLMGateway(
        adapters_by_provider={"groq": groq_stub, "gemini": gemini_stub},
        candidates=[
            ModelCandidate(
                provider="groq",
                model="openai/gpt-oss-20b",
                priority=1,
                max_immediate_retries=2,
            ),
            ModelCandidate(
                provider="gemini",
                model="gemini-3.5-flash-lite",
                priority=2,
                max_immediate_retries=0,
            ),
        ],
        circuit_breaker=breaker,
    )

    # First call: auth error trips groq immediately (1 attempt, not 3) and falls back to gemini
    resp1 = await gateway.complete(_sample_request())
    assert resp1.provider_used == "gemini"
    assert resp1.model_used == "gemini-3.5-flash-lite"
    assert resp1.is_local_only is False
    assert len(groq_stub.complete_calls) == 1
    assert len(gemini_stub.complete_calls) == 1

    # Second call: groq is cooling down so it is skipped completely!
    resp2 = await gateway.complete(_sample_request())
    assert resp2.provider_used == "gemini"
    assert len(groq_stub.complete_calls) == 1
    assert len(gemini_stub.complete_calls) == 2


async def test_streaming_pre_first_token_fallback_succeeds() -> None:
    async def pre_token_fail(_req: LLMRequest) -> AsyncIterator[StreamChunk]:
        raise TransientLLMError("503 overloaded before first token")
        yield StreamChunk(delta="")  # pragma: no cover

    async def healthy_stream(_req: LLMRequest) -> AsyncIterator[StreamChunk]:
        yield StreamChunk(delta="Fallback ", is_final=False)
        yield StreamChunk(delta="stream [1]", is_final=True)

    groq_stub = StubAdapter("groq", stream_fn=pre_token_fail)
    gemini_stub = StubAdapter("gemini", stream_fn=healthy_stream)

    gateway = ResilientLLMGateway(
        adapters_by_provider={"groq": groq_stub, "gemini": gemini_stub},
        candidates=[
            ModelCandidate(
                provider="groq",
                model="openai/gpt-oss-20b",
                priority=1,
                max_immediate_retries=0,
            ),
            ModelCandidate(
                provider="gemini",
                model="gemini-3.5-flash-lite",
                priority=2,
                max_immediate_retries=0,
            ),
        ],
    )

    chunks = [chunk async for chunk in gateway.stream(_sample_request())]
    assert "".join(c.delta for c in chunks) == "Fallback stream [1]"
    assert chunks[0].provider_used == "gemini"
    assert chunks[0].model_used == "gemini-3.5-flash-lite"
    assert len(groq_stub.stream_calls) == 1
    assert len(gemini_stub.stream_calls) == 1


async def test_streaming_mid_stream_failure_never_switches_provider() -> None:
    async def mid_stream_fail(_req: LLMRequest) -> AsyncIterator[StreamChunk]:
        yield StreamChunk(delta="Partial ", is_final=False)
        raise TransientLLMError("Connection reset mid-stream")

    groq_stub = StubAdapter("groq", stream_fn=mid_stream_fail)
    gemini_stub = StubAdapter("gemini")

    gateway = ResilientLLMGateway(
        adapters_by_provider={"groq": groq_stub, "gemini": gemini_stub},
        candidates=[
            ModelCandidate(
                provider="groq",
                model="openai/gpt-oss-20b",
                priority=1,
                max_immediate_retries=1,
            ),
            ModelCandidate(
                provider="gemini",
                model="gemini-3.5-flash-lite",
                priority=2,
                max_immediate_retries=0,
            ),
        ],
    )

    emitted: list[str] = []
    with pytest.raises(StreamInterruptedError) as exc_info:
        async for chunk in gateway.stream(_sample_request()):
            emitted.append(chunk.delta)

    assert emitted == ["Partial "]
    assert exc_info.value.provider == "groq"
    assert exc_info.value.model == "openai/gpt-oss-20b"
    # Critical invariant: fallback provider MUST NOT be called after first token!
    assert len(gemini_stub.stream_calls) == 0
