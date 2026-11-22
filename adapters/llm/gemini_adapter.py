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
from domain.models import LLMMessage, LLMRequest, LLMResponse, StreamChunk

logger = structlog.get_logger(__name__)


class GeminiAdapter:
    """Capability-aware LLMGateway using google-genai Developer API.

    Explicitly honors ModelSpec.supports_temperature (omitting legacy temperature/top_p/top_k
    on Gemini 3.x models) and never fabricates dummy fallback content on network errors.
    """

    def __init__(
        self,
        api_key: str,
        default_model: str = "gemini-3.5-flash-lite",
        *,
        client: Any | None = None,
    ) -> None:
        if client is not None:
            self._client = client
        else:
            from google import genai

            self._client = genai.Client(api_key=api_key)
        self._default_model = default_model

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def is_local(self) -> bool:
        return False

    @staticmethod
    def _build_payload(
        request: LLMRequest, model: str
    ) -> tuple[list[Any], Any]:
        from google.genai import types

        spec = get_model_spec("gemini", model)
        system_parts: list[str] = []
        contents: list[Any] = []
        for msg in request.messages:
            if msg.role == "system":
                system_parts.append(msg.content)
            else:
                role = "model" if msg.role == "assistant" else "user"
                contents.append(
                    types.Content(role=role, parts=[types.Part.from_text(text=msg.content)])
                )

        if not contents:
            contents.append(
                types.Content(role="user", parts=[types.Part.from_text(text="")])
            )

        config_kwargs: dict[str, Any] = {}
        if system_parts:
            config_kwargs["system_instruction"] = "\n\n".join(system_parts)

        max_tokens = (
            min(request.max_tokens, spec.max_output_tokens)
            if request.max_tokens is not None
            else spec.max_output_tokens
        )
        config_kwargs["max_output_tokens"] = max_tokens

        # Critical Gemini 3.x compatibility rule: omit temperature when not supported!
        if spec.supports_temperature and request.temperature is not None:
            config_kwargs["temperature"] = request.temperature

        if request.json_mode and spec.supports_json_mode:
            config_kwargs["response_mime_type"] = "application/json"

        config = types.GenerateContentConfig(**config_kwargs)
        return contents, config

    async def complete(self, request: LLMRequest) -> LLMResponse:
        model = (request.model or self._default_model).strip()
        contents, config = self._build_payload(request, model)
        start = time.perf_counter()
        try:
            response = await self._client.aio.models.generate_content(
                model=model,
                contents=contents,
                config=config,
            )
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            content = (getattr(response, "text", None) or "").strip()
            usage = getattr(response, "usage_metadata", None)
            input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
            output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
            logger.debug(
                "gemini.complete",
                model=model,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
            )
            return LLMResponse(
                content=content,
                provider_used="gemini",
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
        model = (request.model or self._default_model).strip()
        contents, config = self._build_payload(request, model)
        try:
            response_stream = await self._client.aio.models.generate_content_stream(
                model=model,
                contents=contents,
                config=config,
            )
            async for chunk in response_stream:
                try:
                    delta = getattr(chunk, "text", None) or ""
                except ValueError:
                    delta = ""
                if delta:
                    yield StreamChunk(
                        delta=delta,
                        is_final=False,
                        provider_used="gemini",
                        model_used=model,
                        is_local_only=False,
                    )
            yield StreamChunk(
                delta="",
                is_final=True,
                provider_used="gemini",
                model_used=model,
                is_local_only=False,
            )
        except Exception as exc:
            self._raise_classified(exc)

    async def list_available_models(self) -> list[str]:
        try:
            names: list[str] = []
            pager = await self._client.aio.models.list()
            async for item in pager:
                raw_name = getattr(item, "name", None)
                if raw_name:
                    cleaned = str(raw_name).removeprefix("models/")
                    names.append(cleaned)
            return sorted(set(names))
        except Exception as exc:
            logger.warning("gemini.list_models_failed", error=str(exc))
            return []

    @staticmethod
    def _raise_classified(exc: Exception) -> None:
        if isinstance(exc, LLMProviderError):
            raise exc
        raw = str(exc)
        lowered = raw.lower()
        if (
            "429" in raw
            or "rate limit" in lowered
            or "resource_exhausted" in lowered
            or "quota" in lowered
        ):
            raise RateLimitError(raw, retry_after_seconds=10.0) from exc
        if (
            "api_key_invalid" in lowered
            or "api key not valid" in lowered
            or "401" in raw
            or "403" in raw
            or "unauthorized" in lowered
            or "permission_denied" in lowered
        ):
            raise InvalidAPIKeyError(raw) from exc
        if (
            "503" in raw
            or "unavailable" in lowered
            or "overloaded" in lowered
            or "high demand" in lowered
        ):
            raise ModelOverloadedError(raw, retry_after_seconds=2.0) from exc
        if any(
            term in lowered
            for term in (
                "name resolution",
                "connecterror",
                "timeout",
                "dns",
                "getaddrinfo",
                "temporary failure",
                "connection reset",
                "disconnected",
            )
        ):
            raise TransientLLMError(raw, retry_after_seconds=1.5) from exc
        if "400" in raw or "404" in raw or "invalid_argument" in lowered or "not found" in lowered:
            raise NonRetryableLLMError(raw) from exc
        raise LLMProviderError(raw) from exc


def format_messages_preview(messages: list[LLMMessage]) -> int:
    """Utility returning total character length for logging without content leakage."""
    return sum(len(m.content) for m in messages)
