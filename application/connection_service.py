from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

import numpy as np
import structlog

from config.settings import Settings
from domain.errors import NoteNotFoundError, ValidationError
from domain.models import LLMMessage, LLMRequest
from infra.database import Database
from ports.llm_gateway import LLMGateway
from ports.vector_store import VectorStore

logger = structlog.get_logger(__name__)

Stratum = Literal["high", "medium", "borderline"]

_EXPLAIN_SYSTEM_PROMPT = """You are AI Second Brain, a concise knowledge synthesis assistant.
Explain the meaningful conceptual relationship between two notes from the user's personal vault.

RULES:
1. Base your explanation strictly on the two provided note excerpts.
2. Identify shared concepts, complementary ideas, or useful contrasts in 2-4 crisp sentences.
3. Suggest one concrete reason why linking these notes helps the user's thinking.
4. Do not invent facts outside the provided notes."""


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _classify_stratum(similarity: float) -> Stratum:
    if similarity >= 0.65:
        return "high"
    if similarity >= 0.50:
        return "medium"
    return "borderline"


def _excerpt(raw_content: str, limit: int = 320) -> str:
    text = raw_content.replace("\r\n", "\n")
    if text.startswith("---\n"):
        end_idx = text.find("\n---\n", 4)
        if end_idx != -1:
            text = text[end_idx + 5 :]
    collapsed = " ".join(text.strip().split())
    if len(collapsed) > limit:
        return collapsed[:limit].rstrip() + "…"
    return collapsed


class ConnectionService:
    """Discovers semantic note connections (FR-10), explains bridges (FR-11), and stores ratings."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        vector_store: VectorStore,
        llm_gateway: LLMGateway,
    ) -> None:
        self._settings = settings
        self._db = db
        self._vector_store = vector_store
        self._llm_gateway = llm_gateway

    def set_llm_gateway(self, llm_gateway: LLMGateway) -> None:
        self._llm_gateway = llm_gateway

    async def _load_active_vault_state(
        self,
    ) -> tuple[
        dict[str, dict[str, Any]],
        dict[str, np.ndarray],
        set[tuple[str, str]],
    ]:
        """Load active SQLite notes, active indexed_hash centroids, and resolved wikilink pairs."""
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, title, relative_path, file_type, raw_content,
                       indexed_hash, content_hash, word_count, chunk_count
                FROM notes
                WHERE index_status != 'deleting' AND indexed_hash IS NOT NULL
                """
            )
            note_rows = await cur.fetchall()

            tag_cur = await conn.execute("SELECT note_id, tag FROM note_tags ORDER BY tag ASC")
            tags_map: dict[str, list[str]] = {}
            for tr in await tag_cur.fetchall():
                tags_map.setdefault(str(tr["note_id"]), []).append(str(tr["tag"]))

            wl_cur = await conn.execute(
                """
                SELECT source_note_id, resolved_target_note_id
                FROM note_wikilinks
                WHERE resolved_target_note_id IS NOT NULL
                """
            )
            wikilink_pairs: set[tuple[str, str]] = set()
            for wr in await wl_cur.fetchall():
                s_id = str(wr["source_note_id"])
                t_id = str(wr["resolved_target_note_id"])
                if s_id != t_id:
                    a, b = (s_id, t_id) if s_id < t_id else (t_id, s_id)
                    wikilink_pairs.add((a, b))

        notes_by_id: dict[str, dict[str, Any]] = {}
        for r in note_rows:
            nid = str(r["id"])
            notes_by_id[nid] = {
                "id": nid,
                "title": str(r["title"]),
                "relative_path": str(r["relative_path"]),
                "file_type": str(r["file_type"]),
                "raw_content": str(r["raw_content"]),
                "indexed_hash": str(r["indexed_hash"]),
                "content_hash": str(r["content_hash"]),
                "word_count": int(r["word_count"]),
                "chunk_count": int(r["chunk_count"]),
                "tags": tags_map.get(nid, []),
            }

        raw_centroids = await self._vector_store.get_all_centroids()
        active_vecs: dict[str, np.ndarray] = {}
        for c in raw_centroids:
            nid = str(c.get("note_id", ""))
            chash = str(c.get("content_hash", ""))
            emb = c.get("embedding") or []
            note = notes_by_id.get(nid)
            # Active indexed_hash invariant: ignore stale transitional centroids!
            if note is None or chash != note["indexed_hash"] or not emb:
                continue
            vec = np.asarray(emb, dtype=np.float32)
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                active_vecs[nid] = vec / norm

        return notes_by_id, active_vecs, wikilink_pairs

    async def discover_connections(
        self,
        *,
        threshold: float | None = None,
        hidden_only: bool = False,
        tag: str | None = None,
        stratum: Stratum | None = None,
        limit: int = 80,
        recompute: bool = True,
    ) -> dict[str, Any]:
        eff_threshold = (
            float(threshold)
            if threshold is not None
            else float(self._settings.connection_similarity_threshold)
        )
        if not (0.0 <= eff_threshold <= 1.0):
            raise ValidationError("Similarity threshold must be between 0.0 and 1.0.")

        notes_by_id, active_vecs, wikilink_pairs = await self._load_active_vault_state()

        if recompute:
            await self._sync_discovered_pairs(
                notes_by_id=notes_by_id,
                active_vecs=active_vecs,
                wikilink_pairs=wikilink_pairs,
                min_store_threshold=min(eff_threshold, 0.35),
            )

        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT *
                FROM note_connections
                WHERE similarity >= ?
                ORDER BY similarity DESC
                """,
                (eff_threshold,),
            )
            rows = await cur.fetchall()

        norm_tag = tag.strip().lstrip("#").lower() if tag else None
        all_items: list[dict[str, Any]] = []
        hidden_count = 0
        linked_count = 0
        by_stratum = {"high": 0, "medium": 0, "borderline": 0}

        for r in rows:
            a_id = str(r["note_a_id"])
            b_id = str(r["note_b_id"])
            note_a = notes_by_id.get(a_id)
            note_b = notes_by_id.get(b_id)
            if note_a is None or note_b is None:
                continue

            has_wl = bool(r["has_wikilink"])
            row_stratum = str(r["stratum"])
            if norm_tag and (norm_tag not in note_a["tags"] and norm_tag not in note_b["tags"]):
                continue

            if has_wl:
                linked_count += 1
            else:
                hidden_count += 1
            if row_stratum in by_stratum:
                by_stratum[row_stratum] += 1

            if hidden_only and has_wl:
                continue
            if stratum and row_stratum != stratum:
                continue

            all_items.append(self._format_connection_row(r, note_a, note_b))

        safe_limit = max(1, min(limit, 300))
        return {
            "threshold": round(eff_threshold, 4),
            "total": len(all_items),
            "hidden_count": hidden_count,
            "linked_count": linked_count,
            "by_stratum": by_stratum,
            "items": all_items[:safe_limit],
        }

    async def _sync_discovered_pairs(
        self,
        *,
        notes_by_id: dict[str, dict[str, Any]],
        active_vecs: dict[str, np.ndarray],
        wikilink_pairs: set[tuple[str, str]],
        min_store_threshold: float,
    ) -> None:
        note_ids = sorted(active_vecs.keys())
        now = _utc_now_iso()

        discovered: dict[tuple[str, str], dict[str, Any]] = {}
        if len(note_ids) >= 2:
            mat = np.stack([active_vecs[nid] for nid in note_ids], axis=0)
            sim_matrix = mat @ mat.T
            n = len(note_ids)
            for i in range(n):
                id_a = note_ids[i]
                tags_a = set(notes_by_id[id_a]["tags"])
                for j in range(i + 1, n):
                    score = float(sim_matrix[i, j])
                    if score < min_store_threshold:
                        continue
                    id_b = note_ids[j]
                    pair = (id_a, id_b) if id_a < id_b else (id_b, id_a)
                    shared = sorted(tags_a.intersection(notes_by_id[id_b]["tags"]))
                    discovered[pair] = {
                        "similarity": round(max(-1.0, min(1.0, score)), 4),
                        "stratum": _classify_stratum(score),
                        "has_wikilink": 1 if pair in wikilink_pairs else 0,
                        "shared_tags_json": json.dumps(shared),
                    }

        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT id, note_a_id, note_b_id, user_rating, explanation_hashes "
                "FROM note_connections"
            )
            existing_rows = await cur.fetchall()
            existing_map = {
                (str(r["note_a_id"]), str(r["note_b_id"])): r for r in existing_rows
            }

            for pair, info in discovered.items():
                a_id, b_id = pair
                existing = existing_map.get(pair)
                if existing is None:
                    await conn.execute(
                        """
                        INSERT INTO note_connections (
                            id, note_a_id, note_b_id, similarity, stratum,
                            has_wikilink, shared_tags_json, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            str(uuid.uuid4()),
                            a_id,
                            b_id,
                            info["similarity"],
                            info["stratum"],
                            info["has_wikilink"],
                            info["shared_tags_json"],
                            now,
                            now,
                        ),
                    )
                else:
                    # Preserve user ratings & valid cached explanations; clear if notes changed
                    current_hashes = (
                        f"{notes_by_id[a_id]['indexed_hash']}:{notes_by_id[b_id]['indexed_hash']}"
                    )
                    keep_expl = existing["explanation_hashes"] == current_hashes
                    if keep_expl:
                        await conn.execute(
                            """
                            UPDATE note_connections
                            SET similarity = ?, stratum = ?, has_wikilink = ?,
                                shared_tags_json = ?, updated_at = ?
                            WHERE id = ?
                            """,
                            (
                                info["similarity"],
                                info["stratum"],
                                info["has_wikilink"],
                                info["shared_tags_json"],
                                now,
                                str(existing["id"]),
                            ),
                        )
                    else:
                        await conn.execute(
                            """
                            UPDATE note_connections
                            SET similarity = ?, stratum = ?, has_wikilink = ?,
                                shared_tags_json = ?, explanation = NULL,
                                explanation_provider = NULL, explanation_model = NULL,
                                explanation_is_local = 0, explanation_hashes = NULL,
                                updated_at = ?
                            WHERE id = ?
                            """,
                            (
                                info["similarity"],
                                info["stratum"],
                                info["has_wikilink"],
                                info["shared_tags_json"],
                                now,
                                str(existing["id"]),
                            ),
                        )

            # Prune obsolete unrated pairs that no longer meet threshold
            for pair, row in existing_map.items():
                if pair not in discovered and row["user_rating"] is None:
                    await conn.execute(
                        "DELETE FROM note_connections WHERE id = ?",
                        (str(row["id"]),),
                    )
            await conn.commit()

    async def explain_connection(
        self,
        connection_id: str,
        *,
        force_refresh: bool = False,
    ) -> dict[str, Any]:
        """Generate or return cached LLM bridge explanation for a connection (FR-11)."""
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM note_connections WHERE id = ?",
                (connection_id,),
            )
            row = await cur.fetchone()
        if row is None:
            raise NoteNotFoundError(f"Connection '{connection_id}' not found.")

        notes_by_id, _, _ = await self._load_active_vault_state()
        note_a = notes_by_id.get(str(row["note_a_id"]))
        note_b = notes_by_id.get(str(row["note_b_id"]))
        if note_a is None or note_b is None:
            raise NoteNotFoundError("One or both connected notes no longer exist.")

        pair_hashes = f"{note_a['indexed_hash']}:{note_b['indexed_hash']}"
        if (
            not force_refresh
            and row["explanation"]
            and row["explanation_hashes"] == pair_hashes
        ):
            payload = self._format_connection_row(row, note_a, note_b)
            payload["cached"] = True
            return payload

        prompt = (
            f"NOTE A: {note_a['title']} ({note_a['relative_path']})\n"
            f"Tags: {', '.join(note_a['tags']) or 'none'}\n"
            f"Excerpt:\n{note_a['raw_content'][:1800]}\n\n"
            f"---\n\n"
            f"NOTE B: {note_b['title']} ({note_b['relative_path']})\n"
            f"Tags: {', '.join(note_b['tags']) or 'none'}\n"
            f"Excerpt:\n{note_b['raw_content'][:1800]}\n\n"
            f"Semantic Cosine Similarity: {float(row['similarity']):.3f}\n"
            "Explain how Note A and Note B connect."
        )
        llm_resp = await self._llm_gateway.complete(
            LLMRequest(
                messages=[
                    LLMMessage(role="system", content=_EXPLAIN_SYSTEM_PROMPT),
                    LLMMessage(role="user", content=prompt),
                ],
                temperature=0.2,
                max_tokens=450,
            )
        )

        now = _utc_now_iso()
        async with self._db.connection() as conn:
            await conn.execute(
                """
                UPDATE note_connections
                SET explanation = ?, explanation_provider = ?, explanation_model = ?,
                    explanation_is_local = ?, explanation_hashes = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    llm_resp.content,
                    llm_resp.provider_used,
                    llm_resp.model_used,
                    1 if llm_resp.is_local_only else 0,
                    pair_hashes,
                    now,
                    connection_id,
                ),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM note_connections WHERE id = ?",
                (connection_id,),
            )
            updated_row = await cur.fetchone()

        payload = self._format_connection_row(updated_row, note_a, note_b)
        payload["cached"] = False
        return payload

    async def rate_connection(
        self,
        connection_id: str,
        *,
        rating: int,
        rating_note: str | None = None,
    ) -> dict[str, Any]:
        if not (1 <= rating <= 5):
            raise ValidationError("Connection rating must be between 1 and 5.")

        now = _utc_now_iso()
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM note_connections WHERE id = ?",
                (connection_id,),
            )
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Connection '{connection_id}' not found.")

            await conn.execute(
                """
                UPDATE note_connections
                SET user_rating = ?, rating_note = ?, rated_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (rating, (rating_note or "").strip() or None, now, now, connection_id),
            )
            await conn.commit()
            cur2 = await conn.execute(
                "SELECT * FROM note_connections WHERE id = ?",
                (connection_id,),
            )
            updated = await cur2.fetchone()

        notes_by_id, _, _ = await self._load_active_vault_state()
        note_a = notes_by_id.get(str(updated["note_a_id"]))
        note_b = notes_by_id.get(str(updated["note_b_id"]))
        if note_a is None or note_b is None:
            raise NoteNotFoundError("Connected notes no longer exist.")
        return self._format_connection_row(updated, note_a, note_b)

    @staticmethod
    def _format_connection_row(
        row: Any,
        note_a: dict[str, Any],
        note_b: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "similarity": round(float(row["similarity"]), 4),
            "stratum": str(row["stratum"]),
            "has_wikilink": bool(row["has_wikilink"]),
            "shared_tags": json.loads(str(row["shared_tags_json"] or "[]")),
            "explanation": row["explanation"],
            "explanation_provider": row["explanation_provider"],
            "explanation_model": row["explanation_model"],
            "explanation_is_local": bool(row["explanation_is_local"]),
            "user_rating": int(row["user_rating"]) if row["user_rating"] is not None else None,
            "rating_note": row["rating_note"],
            "rated_at": row["rated_at"],
            "note_a": {
                "id": note_a["id"],
                "title": note_a["title"],
                "relative_path": note_a["relative_path"],
                "file_type": note_a["file_type"],
                "tags": note_a["tags"],
                "snippet": _excerpt(note_a["raw_content"]),
            },
            "note_b": {
                "id": note_b["id"],
                "title": note_b["title"],
                "relative_path": note_b["relative_path"],
                "file_type": note_b["file_type"],
                "tags": note_b["tags"],
                "snippet": _excerpt(note_b["raw_content"]),
            },
            "updated_at": str(row["updated_at"]),
        }
