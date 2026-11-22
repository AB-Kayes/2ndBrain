from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass

import structlog

from adapters.llm.gemini_adapter import GeminiAdapter
from adapters.llm.groq_adapter import GroqAdapter
from adapters.llm.ollama_adapter import OllamaAdapter
from adapters.llm.resilience import (
    CircuitBreaker,
    calculate_backoff_with_jitter,
    classify_exception,
)
from config.registry import ProviderName, get_provider_fallback_chain
from config.settings import Settings
from domain.errors import (
    LocalPrivateModeError,
    PermanentLLMError,
    StreamInterruptedError,
    TransientLLMError,
)
from domain.models import LLMRequest, LLMResponse, StreamChunk
from ports.llm_gateway import LLMGateway

logger = structlog.get_logger(__name__)


@dataclass(frozen=True)
class ModelCandidate:
    provider: ProviderName
    model: str
    priority: int
    is_local: bool = False
    max_immediate_retries: int = 1
    base_backoff_sec: float = 0.5
    max_backoff_sec: float = 3.0


class ResilientLLMGateway:
    """Privacy-enforcing, circuit-breaking, pre-first-token-fallback LLM gateway.

    Key architectural guarantees:
    1. Backend-enforced privacy_mode:
       - `local_only`: strictly permits local Ollama candidates only; fail-closed
         with LocalPrivateModeError (never falls back to Groq/Gemini).
       - `cloud_allowed`: runs the configured ordered candidate chain and tags every
         response with the exact `provider_used`, `model_used`, and `is_local_only`.
    2. Pre-first-token streaming boundary:
       - Failures BEFORE the first non-empty token seamlessly retry or fall back to
         the next eligible candidate.
       - Failures AFTER emitting at least one non-empty token immediately raise
         `StreamInterruptedError` and NEVER switch providers mid-stream.
    """

    def __init__(
        self,
        adapters_by_provider: dict[str, LLMGateway],
        candidates: list[ModelCandidate] | Callable[[], list[ModelCandidate]],
        *,
        privacy_mode_getter: Callable[[], str] | None = None,
        circuit_breaker: CircuitBreaker | None = None,
    ) -> None:
        self._adapters = adapters_by_provider
        self._candidates_source = candidates
        self._privacy_mode_getter = privacy_mode_getter or (lambda: "cloud_allowed")
        self._circuit_breaker = circuit_breaker or CircuitBreaker(
            failure_threshold=3,
            cooldown_seconds=30.0,
        )

    @property
    def provider_name(self) -> str:
        mode = self._privacy_mode_getter()
        if mode == "local_only":
            return "resilient_ollama_local"
        return "resilient_gateway"

    @property
    def is_local(self) -> bool:
        return self._privacy_mode_getter() == "local_only"

    @property
    def circuit_breaker(self) -> CircuitBreaker:
        return self._circuit_breaker

    def set_adapters(self, adapters_by_provider: dict[str, LLMGateway]) -> None:
        self._adapters = adapters_by_provider
        self._circuit_breaker.reset()

    def _resolve_candidates(self) -> tuple[str, list[ModelCandidate]]:
        mode = self._privacy_mode_getter()
        raw = (
            self._candidates_source()
            if callable(self._candidates_source)
            else list(self._candidates_source)
        )
        ordered = sorted(raw, key=lambda c: c.priority)

        if mode == "local_only":
            local_only = [
                c
                for c in ordered
                if c.provider == "ollama"
                and c.is_local
                and (adapter := self._adapters.get(c.provider)) is not None
                and adapter.is_local
            ]
            if not local_only:
                raise LocalPrivateModeError(
                    "Local Private Mode is active (privacy_mode=local_only), "
                    "but no local Ollama candidate is configured. Cloud fallback is blocked."
                )
            return mode, local_only

        eligible = [c for c in ordered if c.provider in self._adapters]
        if not eligible:
            raise PermanentLLMError(
                "No LLM provider is configured. Add a Groq or Gemini API key in Settings "
                "(or configure local Ollama)."
            )
        return mode, eligible

    async def complete(self, request: LLMRequest) -> LLMResponse:
        mode, eligible = self._resolve_candidates()
        last_exc: Exception | None = None
        skipped_cooling = 0

        for candidate in eligible:
            candidate_key = f"{candidate.provider}:{candidate.model}"
            adapter = self._adapters.get(candidate.provider)
            if adapter is None:
                continue

            if not self._circuit_breaker.is_available(candidate_key):
                skipped_cooling += 1
                logger.info("resilient_gateway.skipping_cooling", candidate=candidate_key)
                continue

            max_attempts = max(1, candidate.max_immediate_retries + 1)
            for attempt_idx in range(max_attempts):
                cand_req = LLMRequest(
                    messages=request.messages,
                    model=candidate.model,
                    temperature=request.temperature,
                    max_tokens=request.max_tokens,
                    json_mode=request.json_mode,
                    reasoning_effort=request.reasoning_effort,
                )
                start = time.perf_counter()
                try:
                    response = await adapter.complete(cand_req)
                    self._circuit_breaker.record_success(candidate_key)
                    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
                    logger.info(
                        "resilient_gateway.complete_ok",
                        candidate=candidate_key,
                        attempt=attempt_idx + 1,
                        latency_ms=elapsed_ms,
                        privacy_mode=mode,
                    )
                    return LLMResponse(
                        content=response.content,
                        provider_used=candidate.provider,
                        model_used=response.model_used or candidate.model,
                        is_local_only=(candidate.provider == "ollama"),
                        input_tokens=response.input_tokens,
                        output_tokens=response.output_tokens,
                        latency_ms=response.latency_ms or elapsed_ms,
                    )
                except Exception as exc:
                    last_exc = exc
                    is_retryable, category, _ = classify_exception(exc)
                    logger.warning(
                        "resilient_gateway.attempt_failed",
                        candidate=candidate_key,
                        attempt=attempt_idx + 1,
                        category=category,
                        retryable=is_retryable,
                        error=str(exc),
                    )
                    if category == "AUTH_FAILURE":
                        self._circuit_breaker.record_auth_failure(candidate_key)
                        break
                    if not is_retryable:
                        self._circuit_breaker.record_failure(candidate_key)
                        break
                    if attempt_idx >= max_attempts - 1:
                        self._circuit_breaker.record_failure(candidate_key)
                        break
                    delay = calculate_backoff_with_jitter(
                        attempt=attempt_idx,
                        base=candidate.base_backoff_sec,
                        max_backoff=candidate.max_backoff_sec,
                    )
                    await asyncio.sleep(delay)

        if mode == "local_only":
            raise LocalPrivateModeError(
                f"Local Private Mode failed closed: local Ollama is unavailable ({last_exc}). "
                "Cloud fallback to Groq/Gemini is blocked by privacy policy."
            ) from last_exc

        if last_exc is None and skipped_cooling > 0:
            raise TransientLLMError(
                "All configured LLM providers are temporarily in circuit-breaker cooldown.",
                retry_after_seconds=15.0,
            )

        raise TransientLLMError(
            f"All LLM candidates exhausted: {last_exc}",
            retry_after_seconds=5.0,
        ) from last_exc

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        mode, eligible = self._resolve_candidates()
        last_exc: Exception | None = None
        skipped_cooling = 0

        for candidate in eligible:
            candidate_key = f"{candidate.provider}:{candidate.model}"
            adapter = self._adapters.get(candidate.provider)
            if adapter is None:
                continue

            if not self._circuit_breaker.is_available(candidate_key):
                skipped_cooling += 1
                logger.info("resilient_gateway.stream_skipping_cooling", candidate=candidate_key)
                continue

            max_attempts = max(1, candidate.max_immediate_retries + 1)
            for attempt_idx in range(max_attempts):
                cand_req = LLMRequest(
                    messages=request.messages,
                    model=candidate.model,
                    temperature=request.temperature,
                    max_tokens=request.max_tokens,
                    json_mode=request.json_mode,
                    reasoning_effort=request.reasoning_effort,
                )
                emitted_any_token = False
                try:
                    async for chunk in adapter.stream(cand_req):
                        if chunk.delta:
                            emitted_any_token = True
                        yield StreamChunk(
                            delta=chunk.delta,
                            is_final=chunk.is_final,
                            provider_used=candidate.provider,
                            model_used=chunk.model_used or candidate.model,
                            is_local_only=(candidate.provider == "ollama"),
                        )
                    self._circuit_breaker.record_success(candidate_key)
                    return
                except Exception as exc:
                    if emitted_any_token:
                        # Hard mid-stream boundary: NEVER switch provider after user sees output.
                        self._circuit_breaker.record_failure(candidate_key)
                        logger.error(
                            "resilient_gateway.stream_interrupted",
                            candidate=candidate_key,
                            error=str(exc),
                        )
                        raise StreamInterruptedError(
                            provider=candidate.provider,
                            model=candidate.model,
                            message=(
                                f"Stream interrupted mid-response from {candidate.provider} "
                                f"({candidate.model}): {exc}"
                            ),
                        ) from exc

                    # Pre-first-token failure: safe to retry or fall back transparently!
                    last_exc = exc
                    is_retryable, category, _ = classify_exception(exc)
                    logger.warning(
                        "resilient_gateway.stream_pre_token_failed",
                        candidate=candidate_key,
                        attempt=attempt_idx + 1,
                        category=category,
                        retryable=is_retryable,
                        error=str(exc),
                    )
                    if category == "AUTH_FAILURE":
                        self._circuit_breaker.record_auth_failure(candidate_key)
                        break
                    if not is_retryable:
                        self._circuit_breaker.record_failure(candidate_key)
                        break
                    if attempt_idx >= max_attempts - 1:
                        self._circuit_breaker.record_failure(candidate_key)
                        break
                    delay = calculate_backoff_with_jitter(
                        attempt=attempt_idx,
                        base=candidate.base_backoff_sec,
                        max_backoff=candidate.max_backoff_sec,
                    )
                    await asyncio.sleep(delay)

        if mode == "local_only":
            raise LocalPrivateModeError(
                "Local Private Mode stream failed closed: "
                f"local Ollama is unavailable ({last_exc})."
            ) from last_exc

        if last_exc is None and skipped_cooling > 0:
            raise TransientLLMError(
                "All configured LLM providers are temporarily in circuit-breaker cooldown.",
                retry_after_seconds=15.0,
            )

        raise TransientLLMError(
            f"All LLM streaming candidates exhausted before first token: {last_exc}",
            retry_after_seconds=5.0,
        ) from last_exc

    async def list_available_models(self) -> list[str]:
        mode = self._privacy_mode_getter()
        models: list[str] = []
        for provider, adapter in self._adapters.items():
            if mode == "local_only" and not adapter.is_local:
                continue
            found = await adapter.list_available_models()
            models.extend(f"{provider}:{m}" for m in found)
        return models


def build_adapters_from_settings(settings: Settings) -> dict[str, LLMGateway]:
    """Instantiate active provider adapters strictly from live Settings (.env secrets)."""
    adapters: dict[str, LLMGateway] = {}
    if settings.groq_api_key.strip():
        adapters["groq"] = GroqAdapter(
            api_key=settings.groq_api_key.strip(),
            default_model=settings.groq_model,
        )
    if settings.gemini_api_key.strip():
        adapters["gemini"] = GeminiAdapter(
            api_key=settings.gemini_api_key.strip(),
            default_model=settings.gemini_model,
        )
    if settings.ollama_base_url.strip():
        adapters["ollama"] = OllamaAdapter(
            base_url=settings.ollama_base_url.strip(),
            default_model=settings.ollama_model,
        )
    return adapters


def build_candidates_from_settings(settings: Settings) -> list[ModelCandidate]:
    """Build ordered priority chain from live settings (excluding unrequested experimental)."""
    selected_models: dict[ProviderName, str] = {
        "groq": settings.groq_model,
        "gemini": settings.gemini_model,
        "ollama": settings.ollama_model,
    }

    if settings.privacy_mode == "local_only":
        return [
            ModelCandidate(
                provider="ollama",
                model=settings.ollama_model,
                priority=1,
                is_local=True,
                max_immediate_retries=1,
            )
        ]

    provider_order: list[ProviderName] = []
    for p in (settings.primary_llm_provider, settings.fallback_llm_provider):
        if p not in provider_order:
            provider_order.append(p)

    candidates: list[ModelCandidate] = []
    priority = 1
    for provider in provider_order:
        chain = get_provider_fallback_chain(
            provider,
            selected_models[provider],
            include_experimental=settings.allow_experimental_models,
        )
        for spec in chain:
            candidates.append(
                ModelCandidate(
                    provider=provider,
                    model=spec.model_id,
                    priority=priority,
                    is_local=spec.is_local,
                    max_immediate_retries=1,
                )
            )
            priority += 1

    return candidates


def build_resilient_gateway(settings: Settings) -> ResilientLLMGateway:
    """Create a live-settings-aware ResilientLLMGateway."""
    adapters = build_adapters_from_settings(settings)
    return ResilientLLMGateway(
        adapters_by_provider=adapters,
        candidates=lambda: build_candidates_from_settings(settings),
        privacy_mode_getter=lambda: settings.privacy_mode,
    )
