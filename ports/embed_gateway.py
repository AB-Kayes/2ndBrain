from __future__ import annotations

from typing import Protocol


class EmbedGateway(Protocol):
    """Hexagonal port for text embedding providers (NFR-06)."""

    async def embed_texts(self, texts: list[str]) -> list[list[float]]: ...

    @property
    def embedding_dimensions(self) -> int: ...

    @property
    def model_name(self) -> str: ...
