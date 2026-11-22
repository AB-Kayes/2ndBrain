from __future__ import annotations


class SecondBrainError(Exception):
    """Base domain exception (no HTTP status codes coupled here)."""

    def __init__(self, message: str = "") -> None:
        self.message = message
        super().__init__(message)


class ValidationError(SecondBrainError):
    """Invalid user input or unsupported file format/limit."""


class NoteNotFoundError(SecondBrainError):
    """Requested note does not exist."""


class PathSecurityError(SecondBrainError):
    """Blocked path traversal, unallowlisted root, or symlink/reparse escape."""


class InvalidPreviewTokenError(SecondBrainError):
    """Expired, unknown, or mismatched Obsidian sync preview token."""


class SyncConflictError(SecondBrainError):
    """Unresolved bidirectional sync conflict."""


class EmbedProviderError(SecondBrainError):
    """Embedding model computation failure."""


class VectorStoreError(SecondBrainError):
    """Vector store read/write/verification failure."""


# Forward-declared LLM & privacy errors used by Phase 2 resilient gateway.
class LLMProviderError(SecondBrainError):
    pass


class TransientLLMError(LLMProviderError):
    def __init__(self, message: str = "", retry_after_seconds: float = 1.0) -> None:
        self.retry_after_seconds = retry_after_seconds
        super().__init__(message)


class RateLimitError(TransientLLMError):
    def __init__(self, message: str = "", retry_after_seconds: float = 60.0) -> None:
        super().__init__(message, retry_after_seconds=retry_after_seconds)


class ModelOverloadedError(TransientLLMError):
    pass


class NonRetryableLLMError(LLMProviderError):
    pass


class PermanentLLMError(NonRetryableLLMError):
    pass


class InvalidAPIKeyError(NonRetryableLLMError):
    pass


class LocalPrivateModeError(LLMProviderError):
    """Raised when privacy_mode=local_only and local Ollama is unavailable."""


class StreamInterruptedError(LLMProviderError):
    """Raised if an active stream fails after emitting at least one token."""

    def __init__(self, provider: str, model: str, message: str = "") -> None:
        self.provider = provider
        self.model = model
        super().__init__(message or f"Stream interrupted mid-response ({provider}:{model})")
