from __future__ import annotations

from typing import Any, Protocol

from domain.models import NoteChunk, VectorChunkHit


class VectorStore(Protocol):
    """Hexagonal port for versioned vector persistence and retrieval (NFR-06)."""

    async def upsert_chunks(
        self,
        chunks: list[NoteChunk],
        embeddings: list[list[float]],
        note_metadata: dict[str, Any],
    ) -> None: ...

    async def verify_chunks_exist(self, chunk_ids: list[str]) -> bool: ...

    async def upsert_note_centroid(
        self,
        note_id: str,
        content_hash: str,
        embedding: list[float],
        metadata: dict[str, Any],
    ) -> None: ...

    async def verify_centroid_exists(self, centroid_id: str) -> bool: ...

    async def delete_note_versions_except(self, note_id: str, active_hash: str) -> int: ...

    async def delete_note_version(self, note_id: str, content_hash: str) -> int: ...

    async def delete_note_all_versions(self, note_id: str) -> int: ...

    async def query_chunks(
        self,
        query_embedding: list[float],
        top_k: int = 15,
        where: dict[str, Any] | None = None,
    ) -> list[VectorChunkHit]: ...

    async def get_all_centroids(self) -> list[dict[str, Any]]: ...

    async def list_all_chunk_keys(self) -> list[tuple[str, str, str]]: ...

    async def list_all_centroid_keys(self) -> list[tuple[str, str, str]]: ...

    async def delete_chunk_ids(self, ids: list[str]) -> None: ...

    async def delete_centroid_ids(self, ids: list[str]) -> None: ...

    async def count_chunks(self) -> int: ...
