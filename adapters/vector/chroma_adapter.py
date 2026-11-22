from __future__ import annotations

import asyncio
import threading
import time
from pathlib import Path
from typing import Any

import chromadb

from domain.errors import VectorStoreError
from domain.models import NoteChunk, VectorChunkHit


class ChromaVectorStore:
    """Persistent local ChromaDB adapter implementing versioned chunks + note centroids."""

    CHUNKS_COLLECTION = "second_brain_chunks"
    CENTROIDS_COLLECTION = "second_brain_note_centroids"

    def __init__(self, chroma_dir: Path) -> None:
        self._chroma_dir = Path(chroma_dir)
        self._chroma_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._client = chromadb.PersistentClient(path=str(self._chroma_dir))
        self._chunks = self._client.get_or_create_collection(
            name=self.CHUNKS_COLLECTION,
            metadata={"hnsw:space": "cosine"},
        )
        self._centroids = self._client.get_or_create_collection(
            name=self.CENTROIDS_COLLECTION,
            metadata={"hnsw:space": "cosine"},
        )

    @staticmethod
    def _clean_metadata(raw: dict[str, Any]) -> dict[str, str | int | float | bool]:
        cleaned: dict[str, str | int | float | bool] = {}
        for k, v in raw.items():
            if v is None:
                continue
            if isinstance(v, (str, int, float, bool)):
                cleaned[str(k)] = v
            else:
                cleaned[str(k)] = str(v)
        return cleaned

    async def upsert_chunks(
        self,
        chunks: list[NoteChunk],
        embeddings: list[list[float]],
        note_metadata: dict[str, Any],
    ) -> None:
        if not chunks:
            return
        if len(chunks) != len(embeddings):
            raise VectorStoreError("Chunks and embeddings length mismatch")

        ids = [c.chunk_id for c in chunks]
        docs = [c.text for c in chunks]
        metas = [
            self._clean_metadata(
                {
                    **note_metadata,
                    "note_id": c.note_id,
                    "content_hash": c.content_hash,
                    "chunk_index": c.chunk_index,
                    "heading_path": c.heading_path,
                    "start_char": c.start_char,
                    "end_char": c.end_char,
                    "page_number": c.page_number if c.page_number is not None else -1,
                }
            )
            for c in chunks
        ]

        def _upsert_sync() -> None:
            with self._lock:
                self._chunks.upsert(
                    ids=ids,
                    embeddings=embeddings,
                    documents=docs,
                    metadatas=metas,
                )

        try:
            await asyncio.to_thread(_upsert_sync)
        except Exception as exc:
            raise VectorStoreError(f"Chroma chunk upsert failed: {exc}") from exc

    async def verify_chunks_exist(self, chunk_ids: list[str]) -> bool:
        if not chunk_ids:
            return True
        try:
            result = await asyncio.to_thread(self._chunks.get, ids=chunk_ids, include=[])
            found_ids = set(result.get("ids") or [])
            return all(cid in found_ids for cid in chunk_ids)
        except Exception as exc:
            raise VectorStoreError(f"Chroma chunk verification failed: {exc}") from exc

    async def upsert_note_centroid(
        self,
        note_id: str,
        content_hash: str,
        embedding: list[float],
        metadata: dict[str, Any],
    ) -> None:
        centroid_id = f"{note_id}::{content_hash}"
        meta = self._clean_metadata(
            {
                **metadata,
                "note_id": note_id,
                "content_hash": content_hash,
            }
        )
        try:
            await asyncio.to_thread(
                self._centroids.upsert,
                ids=[centroid_id],
                embeddings=[embedding],
                documents=[str(metadata.get("title", note_id))],
                metadatas=[meta],
            )
        except Exception as exc:
            raise VectorStoreError(f"Chroma centroid upsert failed: {exc}") from exc

    async def verify_centroid_exists(self, centroid_id: str) -> bool:
        try:
            result = await asyncio.to_thread(self._centroids.get, ids=[centroid_id], include=[])
            return centroid_id in set(result.get("ids") or [])
        except Exception as exc:
            raise VectorStoreError(f"Chroma centroid verification failed: {exc}") from exc

    def _delete_matching_sync(
        self, collection, note_id: str, keep_hash: str | None = None, only_hash: str | None = None
    ) -> int:
        res = collection.get(where={"note_id": note_id}, include=["metadatas"])
        ids = res.get("ids") or []
        metas = res.get("metadatas") or []
        to_delete: list[str] = []
        for item_id, meta in zip(ids, metas, strict=False):
            ch = str((meta or {}).get("content_hash", ""))
            if keep_hash is not None and ch == keep_hash:
                continue
            if only_hash is not None and ch != only_hash:
                continue
            to_delete.append(item_id)
        if to_delete:
            collection.delete(ids=to_delete)
        return len(to_delete)

    async def delete_note_versions_except(self, note_id: str, active_hash: str) -> int:
        try:
            c1 = await asyncio.to_thread(
                self._delete_matching_sync, self._chunks, note_id, active_hash, None
            )
            c2 = await asyncio.to_thread(
                self._delete_matching_sync, self._centroids, note_id, active_hash, None
            )
            return c1 + c2
        except Exception as exc:
            raise VectorStoreError(f"Chroma version cleanup failed: {exc}") from exc

    async def delete_note_version(self, note_id: str, content_hash: str) -> int:
        try:
            c1 = await asyncio.to_thread(
                self._delete_matching_sync, self._chunks, note_id, None, content_hash
            )
            c2 = await asyncio.to_thread(
                self._delete_matching_sync, self._centroids, note_id, None, content_hash
            )
            return c1 + c2
        except Exception as exc:
            raise VectorStoreError(f"Chroma targeted version delete failed: {exc}") from exc

    async def delete_note_all_versions(self, note_id: str) -> int:
        try:
            c1 = await asyncio.to_thread(
                self._delete_matching_sync, self._chunks, note_id, None, None
            )
            c2 = await asyncio.to_thread(
                self._delete_matching_sync, self._centroids, note_id, None, None
            )
            return c1 + c2
        except Exception as exc:
            raise VectorStoreError(f"Chroma note deletion failed: {exc}") from exc

    async def query_chunks(
        self,
        query_embedding: list[float],
        top_k: int = 15,
        where: dict[str, Any] | None = None,
    ) -> list[VectorChunkHit]:
        def _query_sync() -> list[VectorChunkHit]:
            with self._lock:
                total = self._chunks.count()
                if total == 0:
                    return []
                n_results = min(max(1, top_k), total)
                kwargs: dict[str, Any] = {
                    "query_embeddings": [query_embedding],
                    "n_results": n_results,
                    "include": ["documents", "metadatas", "distances"],
                }
                if where:
                    kwargs["where"] = where

                last_err: Exception | None = None
                res: Any = None
                for attempt in range(3):
                    try:
                        res = self._chunks.query(**kwargs)
                        last_err = None
                        break
                    except Exception as exc:
                        last_err = exc
                        if "Nothing found on disk" in str(exc) and attempt < 2:
                            time.sleep(0.05 * (attempt + 1))
                            continue
                        raise
                if last_err is not None:
                    raise last_err

            ids_list = (res.get("ids") or [[]])[0]
            docs_list = (res.get("documents") or [[]])[0]
            metas_list = (res.get("metadatas") or [[]])[0]
            dists_list = (res.get("distances") or [[]])[0]

            hits: list[VectorChunkHit] = []
            for cid, doc, meta, dist in zip(
                ids_list, docs_list, metas_list, dists_list, strict=False
            ):
                m = meta or {}
                raw_page = m.get("page_number", -1)
                page_num = (
                    int(raw_page) if isinstance(raw_page, (int, float)) and raw_page > 0 else None
                )
                similarity = max(-1.0, min(1.0, 1.0 - float(dist)))
                hits.append(
                    VectorChunkHit(
                        chunk_id=str(cid),
                        note_id=str(m.get("note_id", "")),
                        content_hash=str(m.get("content_hash", "")),
                        chunk_index=int(m.get("chunk_index", 0)),
                        text=str(doc or ""),
                        score=round(similarity, 6),
                        heading_path=str(m.get("heading_path", "")),
                        page_number=page_num,
                        metadata=dict(m),
                    )
                )
            return hits

        try:
            return await asyncio.to_thread(_query_sync)
        except Exception as exc:
            raise VectorStoreError(f"Chroma semantic query failed: {exc}") from exc

    async def get_all_centroids(self) -> list[dict[str, Any]]:
        def _get_sync() -> list[dict[str, Any]]:
            if self._centroids.count() == 0:
                return []
            res = self._centroids.get(include=["embeddings", "metadatas"])
            ids = res.get("ids") or []
            embs = res.get("embeddings")
            metas = res.get("metadatas") or []
            out: list[dict[str, Any]] = []
            for idx, cid in enumerate(ids):
                meta = metas[idx] if idx < len(metas) else {}
                vec = embs[idx] if embs is not None and idx < len(embs) else []
                out.append(
                    {
                        "id": str(cid),
                        "note_id": str((meta or {}).get("note_id", "")),
                        "content_hash": str((meta or {}).get("content_hash", "")),
                        "embedding": [float(x) for x in vec],
                        "metadata": dict(meta or {}),
                    }
                )
            return out

        return await asyncio.to_thread(_get_sync)

    def _list_keys_sync(self, collection) -> list[tuple[str, str, str]]:
        if collection.count() == 0:
            return []
        res = collection.get(include=["metadatas"])
        ids = res.get("ids") or []
        metas = res.get("metadatas") or []
        keys: list[tuple[str, str, str]] = []
        for item_id, meta in zip(ids, metas, strict=False):
            m = meta or {}
            keys.append((str(item_id), str(m.get("note_id", "")), str(m.get("content_hash", ""))))
        return keys

    async def list_all_chunk_keys(self) -> list[tuple[str, str, str]]:
        return await asyncio.to_thread(self._list_keys_sync, self._chunks)

    async def list_all_centroid_keys(self) -> list[tuple[str, str, str]]:
        return await asyncio.to_thread(self._list_keys_sync, self._centroids)

    async def delete_chunk_ids(self, ids: list[str]) -> None:
        if ids:
            await asyncio.to_thread(self._chunks.delete, ids=ids)

    async def delete_centroid_ids(self, ids: list[str]) -> None:
        if ids:
            await asyncio.to_thread(self._centroids.delete, ids=ids)

    async def count_chunks(self) -> int:
        return int(await asyncio.to_thread(self._chunks.count))
