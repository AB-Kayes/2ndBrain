from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx
import structlog

from config.registry import get_model_spec
from domain.errors import (
    LLMProviderError,
    NonRetryableLLMError,
    TransientLLMError,
)
from domain.models import LLMRequest, LLMResponse, StreamChunk

logger = structlog.get_logger(__name__)


class OllamaAdapter:
    """Local-only LLMGateway talking directly to the user's local Ollama server."""

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:11434",
        default_model: str = "llama3.1:8b",
        *,
        timeout_seconds: float = 120.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._default_model = default_model
        self._timeout = httpx.Timeout(timeout_seconds, connect=5.0)
        self._transport = transport

    @property
    def provider_name(self) -> str:
        return "ollama"

    @property
    def is_local(self) -> bool:
        return True

    def _make_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._base_url,
            timeout=self._timeout,
            transport=self._transport,
        )

    def _build_body(self, request: LLMRequest, *, stream: bool) -> tuple[str, dict[str, Any]]:
        model = (request.model or self._default_model).strip()
        spec = get_model_spec("ollama", model)
        options: dict[str, Any] = {}
        if spec.supports_temperature and request.temperature is not None:
            options["temperature"] = request.temperature
        max_tokens = (
            min(request.max_tokens, spec.max_output_tokens)
            if request.max_tokens is not None
            else spec.max_output_tokens
        )
        options["num_predict"] = max_tokens

        body: dict[str, Any] = {
            "model": model,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            "stream": stream,
            "options": options,
        }
        if request.json_mode and spec.supports_json_mode:
            body["format"] = "json"
        return model, body

    async def complete(self, request: LLMRequest) -> LLMResponse:
        model, body = self._build_body(request, stream=False)
        start = time.perf_counter()
        try:
            async with self._make_client() as client:
                resp = await client.post("/api/chat", json=body)
                if resp.status_code == 404:
                    raise NonRetryableLLMError(
                        f"Ollama model '{model}' not found locally. Run: ollama pull {model}"
                    )
                if resp.status_code >= 500:
                    raise TransientLLMError(f"Ollama server error {resp.status_code}: {resp.text}")
                resp.raise_for_status()
                payload = resp.json()

            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            message = payload.get("message") or {}
            content = str(message.get("content") or "").strip()
            input_tokens = int(payload.get("prompt_eval_count") or 0)
            output_tokens = int(payload.get("eval_count") or 0)
            return LLMResponse(
                content=content,
                provider_used="ollama",
                model_used=model,
                is_local_only=True,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
            )
        except LLMProviderError:
            raise
        except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
            raise TransientLLMError(
                f"Local Ollama server at {self._base_url} is unreachable: {exc}",
                retry_after_seconds=1.5,
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise NonRetryableLLMError(f"Ollama HTTP {exc.response.status_code}: {exc}") from exc
        except Exception as exc:
            raise LLMProviderError(f"Ollama inference failed: {exc}") from exc

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        model, body = self._build_body(request, stream=True)
        try:
            async with (
                self._make_client() as client,
                client.stream("POST", "/api/chat", json=body) as resp,
            ):
                if resp.status_code == 404:
                    raise NonRetryableLLMError(
                        f"Ollama model '{model}' not found locally. Run: ollama pull {model}"
                    )
                if resp.status_code >= 500:
                    raise TransientLLMError(f"Ollama server error {resp.status_code}")
                resp.raise_for_status()

                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    msg = data.get("message") or {}
                    delta = str(msg.get("content") or "")
                    done = bool(data.get("done", False))
                    if delta or done:
                        yield StreamChunk(
                            delta=delta,
                            is_final=done,
                            provider_used="ollama",
                            model_used=model,
                            is_local_only=True,
                        )
        except LLMProviderError:
            raise
        except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
            raise TransientLLMError(
                f"Local Ollama server at {self._base_url} is unreachable: {exc}",
                retry_after_seconds=1.5,
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise NonRetryableLLMError(f"Ollama HTTP {exc.response.status_code}: {exc}") from exc
        except Exception as exc:
            raise LLMProviderError(f"Ollama stream failed: {exc}") from exc

    async def list_available_models(self) -> list[str]:
        try:
            async with self._make_client() as client:
                resp = await client.get("/api/tags")
                if resp.status_code != 200:
                    return []
                payload = resp.json()
                models = payload.get("models") or []
                return sorted(str(m.get("name")) for m in models if m.get("name"))
        except Exception as exc:
            logger.debug("ollama.list_models_unavailable", error=str(exc))
            return []
