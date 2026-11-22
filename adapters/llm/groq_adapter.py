from __future__ import annotations

import time
from collections.abc import AsyncIterator
from typing import Any

import structlog

from config.registry import get_model_spec
from domain.errors import (
    InvalidAPIKeyError,
    LLMProviderError,
    ModelOverloadedError,
    NonRetryableLLMError,
    RateLimitError,
    TransientLLMError,
)
from domain.models import LLMRequest, LLMResponse, StreamChunk

logger = structlog.get_logger(__name__)


class GroqAdapter:
    """Capability-aware LLMGateway implementation using the Groq async Python SDK."""

    def __init__(
        self,
        api_key: str,
        default_model: str = "openai/gpt-oss-20b",
        *,
        client: Any | None = None,
    ) -> None:
        if client is not None:
            self._client = client
        else:
            from groq import AsyncGroq

            self._client = AsyncGroq(api_key=api_key)
        self._default_model = default_model

    @property
    def provider_name(self) -> str:
        return "groq"

    @property
    def is_local(self) -> bool:
        return False

    def _build_kwargs(self, request: LLMRequest, *, stream: bool) -> tuple[str, dict[str, Any]]:
        model = (request.model or self._default_model).strip()
        spec = get_model_spec("groq", model)
        messages = [{"role": m.role, "content": m.content} for m in request.messages]

        max_tokens = (
            min(request.max_tokens, spec.max_output_tokens)
            if request.max_tokens is not None
            else spec.max_output_tokens
        )
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "max_tokens": max_tokens,
        }
        if stream:
            kwargs["stream"] = True
        if spec.supports_temperature and request.temperature is not None:
            kwargs["temperature"] = request.temperature
        if request.json_mode and spec.supports_json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if request.reasoning_effort and spec.supports_reasoning_effort:
            kwargs["reasoning_effort"] = request.reasoning_effort
        return model, kwargs

    async def complete(self, request: LLMRequest) -> LLMResponse:
        model, kwargs = self._build_kwargs(request, stream=False)
        start = time.perf_counter()
        try:
            response = await self._client.chat.completions.create(**kwargs)
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            choice = response.choices[0]
            content = (choice.message.content or "").strip()
            usage = getattr(response, "usage", None)
            input_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
            output_tokens = int(getattr(usage, "completion_tokens", 0) or 0)
            logger.debug(
                "groq.complete",
                model=model,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
            )
            return LLMResponse(
                content=content,
                provider_used="groq",
                model_used=model,
                is_local_only=False,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
            )
        except Exception as exc:
            self._raise_classified(exc)
            raise LLMProviderError(str(exc)) from exc  # pragma: no cover

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        model, kwargs = self._build_kwargs(request, stream=True)
        try:
            response_stream = await self._client.chat.completions.create(**kwargs)
            async for chunk in response_stream:
                if not getattr(chunk, "choices", None):
                    continue
                choice = chunk.choices[0]
                delta = getattr(getattr(choice, "delta", None), "content", None) or ""
                is_final = getattr(choice, "finish_reason", None) is not None
                if delta or is_final:
                    yield StreamChunk(
                        delta=delta,
                        is_final=is_final,
                        provider_used="groq",
                        model_used=model,
                        is_local_only=False,
                    )
        except Exception as exc:
            self._raise_classified(exc)

    async def list_available_models(self) -> list[str]:
        try:
            listing = await self._client.models.list()
            items = getattr(listing, "data", []) or []
            return sorted(str(item.id) for item in items if getattr(item, "id", None))
        except Exception as exc:
            logger.warning("groq.list_models_failed", error=str(exc))
            return []

    @staticmethod
    def _raise_classified(exc: Exception) -> None:
        if isinstance(exc, LLMProviderError):
            raise exc
        raw = str(exc)
        lowered = raw.lower()
        if "429" in raw or "rate limit" in lowered or "quota" in lowered:
            raise RateLimitError(raw, retry_after_seconds=10.0) from exc
        if (
            "401" in raw
            or "403" in raw
            or "unauthorized" in lowered
            or "invalid api key" in lowered
        ):
            raise InvalidAPIKeyError(raw) from exc
        if "503" in raw or "overloaded" in lowered or "unavailable" in lowered:
            raise ModelOverloadedError(raw, retry_after_seconds=2.0) from exc
        if (
            "400" in raw
            or "404" in raw
            or "model_not_found" in lowered
            or "decommissioned" in lowered
        ):
            raise NonRetryableLLMError(raw) from exc
        if any(
            term in lowered
            for term in ("timeout", "connect", "dns", "getaddrinfo", "reset", "disconnected")
        ):
            raise TransientLLMError(raw, retry_after_seconds=1.5) from exc
        raise LLMProviderError(raw) from exc
