from __future__ import annotations

import re
import time
from typing import Any

from domain.models import SearchCompareData, SearchHit, SearchResponseData
from infra.database import Database
from ports.embed_gateway import EmbedGateway
from ports.vector_store import VectorStore

_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")
_FTS_STOPWORDS: frozenset[str] = frozenset(
    {
        "a",
        "about",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "do",
        "does",
        "for",
        "from",
        "have",
        "how",
        "i",
        "in",
        "is",
        "it",
        "my",
        "of",
        "on",
        "or",
        "that",
        "the",
        "this",
        "to",
        "was",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "with",
    }
)


def build_safe_fts_query(raw_query: str) -> str:
    """Convert arbitrary user input into a safe FTS5 MATCH expression."""
    raw_tokens = [tok.lower() for tok in _TOKEN_RE.findall(raw_query) if tok]
    if not raw_tokens:
        return ""
    filtered = [t for t in raw_tokens if t not in _FTS_STOPWORDS and len(t) > 1]
    tokens = filtered or raw_tokens
    unique_tokens: list[str] = []
    seen: set[str] = set()
    for t in tokens:
        if t not in seen:
            seen.add(t)
            unique_tokens.append(t)
    # Match content terms (BM25 naturally ranks documents matching more terms highest)
    return " OR ".join(f'"{t}"' for t in unique_tokens)


class SearchService:
    """Provides active-version-filtered Semantic (ChromaDB) and Keyword (SQLite FTS5) search."""

    def __init__(
        self,
        db: Database,
        embedder: EmbedGateway,
        vector_store: VectorStore,
    ) -> None:
        self._db = db
        self._embedder = embedder
        self._vector_store = vector_store

    async def semantic_search(
        self,
        query: str,
        *,
        top_k: int = 10,
        tag: str | None = None,
        file_type: str | None = None,
    ) -> SearchResponseData:
        start = time.perf_counter()
        cleaned = query.strip()
        if not cleaned:
            return SearchResponseData(query=query, engine="semantic", hits=[], latency_ms=0.0)

        query_vec = (await self._embedder.embed_texts([cleaned]))[0]
        # Fetch extra candidates so stale transitional versions or tag filters don't starve top_k
        candidate_k = max(20, top_k * 4)
        raw_hits = await self._vector_store.query_chunks(query_vec, top_k=candidate_k)

        candidate_note_ids = list({h.note_id for h in raw_hits if h.note_id})
        if not candidate_note_ids:
            elapsed = round((time.perf_counter() - start) * 1000, 2)
            return SearchResponseData(query=query, engine="semantic", hits=[], latency_ms=elapsed)

        placeholders = ",".join("?" for _ in candidate_note_ids)
        async with self._db.connection() as conn:
            cur = await conn.execute(
                f"""
                SELECT id, title, relative_path, file_type, indexed_hash, index_status
                FROM notes
                WHERE id IN ({placeholders})
                """,
                candidate_note_ids,
            )
            note_rows = {str(r["id"]): r for r in await cur.fetchall()}

            tag_cur = await conn.execute(
                f"""
                SELECT note_id, tag FROM note_tags
                WHERE note_id IN ({placeholders})
                ORDER BY tag ASC
                """,
                candidate_note_ids,
            )
            tags_map: dict[str, list[str]] = {}
            for tr in await tag_cur.fetchall():
                tags_map.setdefault(str(tr["note_id"]), []).append(str(tr["tag"]))

        norm_tag = tag.strip().lstrip("#").lower() if tag else None
        norm_type = file_type.strip().lower() if file_type else None

        best_by_note: dict[str, SearchHit] = {}
        for chunk in raw_hits:
            row = note_rows.get(chunk.note_id)
            if row is None or str(row["index_status"]) == "deleting":
                continue
            # Mandatory no-duplicate rule: only accept SQLite's active indexed_hash!
            if not row["indexed_hash"] or chunk.content_hash != str(row["indexed_hash"]):
                continue

            if norm_type and str(row["file_type"]).lower() != norm_type:
                continue
            note_tags = tags_map.get(chunk.note_id, [])
            if norm_tag and norm_tag not in note_tags:
                continue

            prev = best_by_note.get(chunk.note_id)
            if prev is None or chunk.score > prev.score:
                snippet = chunk.text[:280].strip()
                if len(chunk.text) > 280:
                    snippet += "…"
                best_by_note[chunk.note_id] = SearchHit(
                    note_id=chunk.note_id,
                    title=str(row["title"]),
                    relative_path=str(row["relative_path"]),
                    file_type=str(row["file_type"]),
                    score=round(float(chunk.score), 4),
                    snippet=snippet,
                    chunk_index=chunk.chunk_index,
                    heading_path=chunk.heading_path,
                    tags=note_tags,
                    engine="semantic",
                )

        ranked = sorted(best_by_note.values(), key=lambda h: h.score, reverse=True)[:top_k]
        elapsed = round((time.perf_counter() - start) * 1000, 2)
        return SearchResponseData(query=query, engine="semantic", hits=ranked, latency_ms=elapsed)

    async def keyword_search(
        self,
        query: str,
        *,
        top_k: int = 10,
        tag: str | None = None,
        file_type: str | None = None,
    ) -> SearchResponseData:
        start = time.perf_counter()
        fts_expr = build_safe_fts_query(query)
        if not fts_expr:
            return SearchResponseData(query=query, engine="keyword", hits=[], latency_ms=0.0)

        clauses = ["notes_fts MATCH ?", "n.index_status != 'deleting'"]
        params: list[Any] = [fts_expr]

        if file_type and file_type.strip():
            clauses.append("n.file_type = ?")
            params.append(file_type.strip().lower())
        if tag and tag.strip():
            clauses.append(
                "EXISTS (SELECT 1 FROM note_tags t WHERE t.note_id = n.id AND t.tag = ?)"
            )
            params.append(tag.strip().lstrip("#").lower())

        where_sql = " AND ".join(clauses)
        async with self._db.connection() as conn:
            cur = await conn.execute(
                f"""
                SELECT
                    n.id,
                    n.title,
                    n.relative_path,
                    n.file_type,
                    bm25(notes_fts, 2.0, 1.0, 1.5) AS rank_score,
                    snippet(notes_fts, 2, '<mark>', '</mark>', ' … ', 24) AS match_snippet
                FROM notes_fts
                JOIN notes n ON n.id = notes_fts.note_id
                WHERE {where_sql}
                ORDER BY rank_score ASC
                LIMIT ?
                """,
                [*params, top_k],
            )
            rows = await cur.fetchall()
            note_ids = [str(r["id"]) for r in rows]
            tags_map: dict[str, list[str]] = {}
            if note_ids:
                placeholders = ",".join("?" for _ in note_ids)
                tcur = await conn.execute(
                    f"SELECT note_id, tag FROM note_tags "
                    f"WHERE note_id IN ({placeholders}) ORDER BY tag ASC",
                    note_ids,
                )
                for tr in await tcur.fetchall():
                    tags_map.setdefault(str(tr["note_id"]), []).append(str(tr["tag"]))

        hits: list[SearchHit] = []
        for r in rows:
            # SQLite FTS5 bm25() returns negative scores where more negative = better match.
            raw_bm25 = float(r["rank_score"])
            positive_score = (
                round(1.0 / (1.0 + max(0.0, raw_bm25 + 10.0) / 10.0), 4)
                if raw_bm25 >= 0
                else round(abs(raw_bm25), 4)
            )
            hits.append(
                SearchHit(
                    note_id=str(r["id"]),
                    title=str(r["title"]),
                    relative_path=str(r["relative_path"]),
                    file_type=str(r["file_type"]),
                    score=positive_score,
                    snippet=str(r["match_snippet"] or ""),
                    chunk_index=None,
                    heading_path="",
                    tags=tags_map.get(str(r["id"]), []),
                    engine="keyword",
                )
            )

        elapsed = round((time.perf_counter() - start) * 1000, 2)
        return SearchResponseData(query=query, engine="keyword", hits=hits, latency_ms=elapsed)

    async def compare_search(
        self,
        query: str,
        *,
        top_k: int = 10,
        tag: str | None = None,
        file_type: str | None = None,
    ) -> SearchCompareData:
        sem = await self.semantic_search(query, top_k=top_k, tag=tag, file_type=file_type)
        kw = await self.keyword_search(query, top_k=top_k, tag=tag, file_type=file_type)

        sem_ids = [h.note_id for h in sem.hits]
        kw_ids = [h.note_id for h in kw.hits]
        sem_set = set(sem_ids)
        kw_set = set(kw_ids)

        overlap = [nid for nid in sem_ids if nid in kw_set]
        sem_only = [nid for nid in sem_ids if nid not in kw_set]
        kw_only = [nid for nid in kw_ids if nid not in sem_set]

        return SearchCompareData(
            query=query,
            semantic=sem,
            keyword=kw,
            overlap_note_ids=overlap,
            semantic_only_note_ids=sem_only,
            keyword_only_note_ids=kw_only,
        )
