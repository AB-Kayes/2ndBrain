from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Protocol, runtime_checkable

from domain.models import LLMRequest, LLMResponse, StreamChunk


@runtime_checkable
class LLMGateway(Protocol):
    """Hexagonal port for chat completion & streaming LLM providers."""

    @property
    def provider_name(self) -> str: ...

    @property
    def is_local(self) -> bool: ...

    async def complete(self, request: LLMRequest) -> LLMResponse: ...

    def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]: ...

    async def list_available_models(self) -> list[str]: ...
