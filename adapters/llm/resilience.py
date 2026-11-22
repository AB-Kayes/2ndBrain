from __future__ import annotations

import random
import time

import structlog

from domain.errors import (
    InvalidAPIKeyError,
    ModelOverloadedError,
    NonRetryableLLMError,
    PermanentLLMError,
    RateLimitError,
    TransientLLMError,
)

logger = structlog.get_logger(__name__)


def classify_exception(exc: Exception) -> tuple[bool, str, float]:
    """Classify an LLM exception into (is_retryable, category, suggested_backoff_seconds)."""
    if isinstance(exc, RateLimitError):
        return True, "RATE_LIMIT", float(getattr(exc, "retry_after_seconds", 5.0) or 5.0)
    if isinstance(exc, (ModelOverloadedError, TransientLLMError)):
        return True, "TRANSIENT_OVERLOAD", float(getattr(exc, "retry_after_seconds", 1.0) or 1.0)
    if isinstance(exc, InvalidAPIKeyError):
        return False, "AUTH_FAILURE", 0.0
    if isinstance(exc, (NonRetryableLLMError, PermanentLLMError)):
        return False, "PERMANENT_ERROR", 0.0

    raw = str(exc)
    error_str = raw.lower()

    if any(
        term in error_str
        for term in (
            "api_key_invalid",
            "apikeyinvalid",
            "invalid api key",
            "api key not valid",
            "invalid_argument: api_key",
            "401 unauthorized",
            "unauthenticated",
        )
    ):
        return False, "AUTH_FAILURE", 0.0

    if (
        "503" in raw
        or "high demand" in error_str
        or "unavailable" in error_str
        or "overloaded" in error_str
    ):
        return True, "503_HIGH_DEMAND", 1.5

    if (
        "429" in raw
        or "rate limit" in error_str
        or "resource_exhausted" in error_str
        or "quota" in error_str
    ):
        return True, "429_RATE_LIMIT", 3.0

    if any(
        term in error_str
        for term in (
            "connecterror",
            "connecttimeout",
            "readtimeout",
            "timeout",
            "timed out",
            "getaddrinfo",
            "name resolution",
            "temporary failure",
            "connection reset",
            "connection refused",
            "remote end closed",
            "broken pipe",
            "server disconnected",
        )
    ):
        return True, "NETWORK_TRANSIENT", 1.0

    if any(
        code in error_str
        for code in (
            "500",
            "502",
            "504",
            "internal server error",
            "bad gateway",
            "gateway timeout",
        )
    ):
        return True, "UPSTREAM_5XX", 2.0

    if any(
        code in error_str
        for code in ("400", "401", "403", "404", "invalid_argument", "permission_denied")
    ):
        return False, "PERMANENT_CLIENT_ERROR", 0.0

    return True, "UNKNOWN_EXCEPTION", 1.0


def calculate_backoff_with_jitter(
    attempt: int,
    base: float = 0.5,
    max_backoff: float = 3.0,
    jitter_factor: float = 0.5,
) -> float:
    """Compute bounded exponential backoff with jitter."""
    exp_backoff = min(max_backoff, base * (2 ** max(0, attempt)))
    min_val = exp_backoff * (1.0 - jitter_factor)
    return random.uniform(min_val, exp_backoff)


class CircuitBreaker:
    """In-memory per-candidate circuit breaker preventing retry storms on degraded providers."""

    def __init__(self, failure_threshold: int = 3, cooldown_seconds: float = 30.0) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._consecutive_failures: dict[str, int] = {}
        self._cooldown_until: dict[str, float] = {}

    def is_available(self, key: str) -> bool:
        return self._cooldown_until.get(key, 0.0) <= time.time()

    def record_success(self, key: str) -> None:
        self._consecutive_failures[key] = 0
        self._cooldown_until.pop(key, None)

    def record_failure(self, key: str) -> None:
        fails = self._consecutive_failures.get(key, 0) + 1
        self._consecutive_failures[key] = fails
        if fails >= self.failure_threshold:
            self._cooldown_until[key] = time.time() + self.cooldown_seconds
            logger.warning(
                "circuit_breaker.tripped",
                candidate_key=key,
                consecutive_failures=fails,
                cooldown_seconds=self.cooldown_seconds,
            )

    def record_auth_failure(self, key: str, cooldown_seconds: float = 600.0) -> None:
        self._consecutive_failures[key] = self.failure_threshold
        self._cooldown_until[key] = time.time() + cooldown_seconds
        logger.warning(
            "circuit_breaker.auth_failure_tripped",
            candidate_key=key,
            cooldown_seconds=cooldown_seconds,
        )

    def reset(self, prefix: str | None = None) -> None:
        """Clear cooldowns (e.g., after the user updates API keys in Settings)."""
        if prefix is None:
            self._consecutive_failures.clear()
            self._cooldown_until.clear()
            return
        for key in list(self._consecutive_failures):
            if key.startswith(prefix):
                self._consecutive_failures.pop(key, None)
        for key in list(self._cooldown_until):
            if key.startswith(prefix):
                self._cooldown_until.pop(key, None)
