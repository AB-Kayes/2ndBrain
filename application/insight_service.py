from __future__ import annotations

import json
import time
import uuid
from collections import Counter
from datetime import UTC, datetime
from typing import Any

import numpy as np
import structlog
from sklearn.cluster import AgglomerativeClustering

from domain.errors import NoteNotFoundError, ValidationError
from domain.models import LLMMessage, LLMRequest
from infra.database import Database
from ports.llm_gateway import LLMGateway
from ports.vector_store import VectorStore

logger = structlog.get_logger(__name__)

_INSIGHT_SYSTEM_PROMPT = """You are AI Second Brain, generating cross-note knowledge insights.
Synthesize the core ideas, patterns, tensions, and actionable takeaways across the numbered notes.

RULES:
1. Ground EVERY factual claim exclusively in the provided numbered notes using inline [1], [2], etc.
2. Highlight how ideas across multiple notes reinforce, extend, or contrast with each other.
3. Return clean Markdown starting with a short 2-3 sentence synthesis, followed by bullet
   points of key cross-note themes with [N] citations.
4. Do NOT fabricate external facts not present in the provided notes."""


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _infer_cluster_label(notes: list[dict[str, Any]]) -> tuple[str, list[str]]:
    tag_counts: Counter[str] = Counter()
    for n in notes:
        for t in n["tags"]:
            tag_counts[t] += 1
    top_tags = [t for t, _ in tag_counts.most_common(4)]
    if top_tags:
        label = " / ".join(t.replace("-", " ").title() for t in top_tags[:2])
        return label, top_tags
    titles = [n["title"] for n in notes[:2]]
    return f"{' & '.join(titles)} Cluster", []


class InsightService:
    """Clusters active indexed notes and generates cited cross-note insight summaries (FR-12)."""

    def __init__(
        self,
        db: Database,
        vector_store: VectorStore,
        llm_gateway: LLMGateway,
    ) -> None:
        self._db = db
        self._vector_store = vector_store
        self._llm_gateway = llm_gateway

    def set_llm_gateway(self, llm_gateway: LLMGateway) -> None:
        self._llm_gateway = llm_gateway

    async def _load_active_notes_with_centroids(
        self,
    ) -> tuple[dict[str, dict[str, Any]], dict[str, np.ndarray]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, title, relative_path, file_type, raw_content,
                       indexed_hash, word_count
                FROM notes
                WHERE index_status != 'deleting' AND indexed_hash IS NOT NULL
                """
            )
            rows = await cur.fetchall()
            tcur = await conn.execute("SELECT note_id, tag FROM note_tags ORDER BY tag ASC")
            tags_map: dict[str, list[str]] = {}
            for tr in await tcur.fetchall():
                tags_map.setdefault(str(tr["note_id"]), []).append(str(tr["tag"]))

        notes_by_id: dict[str, dict[str, Any]] = {}
        for r in rows:
            nid = str(r["id"])
            notes_by_id[nid] = {
                "id": nid,
                "title": str(r["title"]),
                "relative_path": str(r["relative_path"]),
                "file_type": str(r["file_type"]),
                "raw_content": str(r["raw_content"]),
                "indexed_hash": str(r["indexed_hash"]),
                "word_count": int(r["word_count"]),
                "tags": tags_map.get(nid, []),
            }

        raw_centroids = await self._vector_store.get_all_centroids()
        vecs: dict[str, np.ndarray] = {}
        for c in raw_centroids:
            nid = str(c.get("note_id", ""))
            chash = str(c.get("content_hash", ""))
            emb = c.get("embedding") or []
            note = notes_by_id.get(nid)
            if note is None or chash != note["indexed_hash"] or not emb:
                continue
            v = np.asarray(emb, dtype=np.float32)
            norm = float(np.linalg.norm(v))
            if norm > 0:
                vecs[nid] = v / norm

        return notes_by_id, vecs

    async def preview_clusters(
        self,
        *,
        distance_threshold: float = 0.55,
        max_clusters: int = 8,
    ) -> list[dict[str, Any]]:
        """Run cosine agglomerative clustering locally without calling any LLM."""
        if not (0.05 <= distance_threshold <= 0.95):
            raise ValidationError("distance_threshold must be between 0.05 and 0.95.")

        notes_by_id, vecs = await self._load_active_notes_with_centroids()
        note_ids = sorted(vecs.keys())
        if len(note_ids) < 2:
            return []

        mat = np.stack([vecs[nid] for nid in note_ids], axis=0)
        clustering = AgglomerativeClustering(
            n_clusters=None,
            metric="cosine",
            linkage="average",
            distance_threshold=distance_threshold,
        )
        labels = clustering.fit_predict(mat)

        grouped: dict[int, list[int]] = {}
        for idx, cid in enumerate(labels):
            grouped.setdefault(int(cid), []).append(idx)

        clusters: list[dict[str, Any]] = []
        for cid, indices in grouped.items():
            if len(indices) < 2:
                continue
            sub_mat = mat[indices]
            sim = sub_mat @ sub_mat.T
            pair_count = len(indices) * (len(indices) - 1) / 2
            upper_sum = float(np.sum(np.triu(sim, k=1)))
            cohesion = round(upper_sum / max(1.0, pair_count), 4)

            member_notes = [notes_by_id[note_ids[i]] for i in indices]
            label, themes = _infer_cluster_label(member_notes)
            clusters.append(
                {
                    "cluster_index": cid,
                    "label": label,
                    "key_themes": themes,
                    "cohesion_score": cohesion,
                    "note_count": len(member_notes),
                    "notes": [
                        {
                            "id": n["id"],
                            "title": n["title"],
                            "relative_path": n["relative_path"],
                            "tags": n["tags"],
                        }
                        for n in member_notes
                    ],
                }
            )

        clusters.sort(key=lambda c: (c["note_count"], c["cohesion_score"]), reverse=True)
        return clusters[: max(1, min(max_clusters, 20))]

    async def generate_insights(
        self,
        *,
        note_ids: list[str] | None = None,
        cluster_label: str | None = None,
        distance_threshold: float = 0.55,
        max_clusters: int = 3,
    ) -> list[dict[str, Any]]:
        """Synthesize cross-note insights for explicit note_ids or auto-discovered clusters."""
        notes_by_id, vecs = await self._load_active_notes_with_centroids()
        targets: list[tuple[str, list[str], float, list[dict[str, Any]]]] = []

        if note_ids:
            unique_ids = list(dict.fromkeys(note_ids))
            selected = [notes_by_id[nid] for nid in unique_ids if nid in notes_by_id]
            if len(selected) < 2:
                raise ValidationError(
                    "Select at least 2 indexed notes to synthesize a cross-note insight."
                )
            # Compute cohesion across selected notes
            selected_vecs = [vecs[n["id"]] for n in selected if n["id"] in vecs]
            cohesion = 0.0
            if len(selected_vecs) >= 2:
                sub = np.stack(selected_vecs, axis=0)
                sim = sub @ sub.T
                pair_cnt = len(selected_vecs) * (len(selected_vecs) - 1) / 2
                cohesion = round(float(np.sum(np.triu(sim, k=1))) / max(1.0, pair_cnt), 4)
            inferred_label, themes = _infer_cluster_label(selected)
            resolved_label = cluster_label.strip() if cluster_label else inferred_label
            targets.append((resolved_label, themes, cohesion, selected))
        else:
            clusters = await self.preview_clusters(
                distance_threshold=distance_threshold,
                max_clusters=max_clusters,
            )
            if not clusters:
                raise ValidationError(
                    "No multi-note clusters found at this threshold. Import more related notes "
                    "or increase distance_threshold."
                )
            for cl in clusters[:max_clusters]:
                members = [
                    notes_by_id[n["id"]] for n in cl["notes"] if n["id"] in notes_by_id
                ]
                if len(members) >= 2:
                    targets.append(
                        (
                            str(cl["label"]),
                            list(cl["key_themes"]),
                            float(cl["cohesion_score"]),
                            members,
                        )
                    )

        created_insights: list[dict[str, Any]] = []
        for label, themes, cohesion, members in targets:
            item = await self._synthesize_single_cluster(label, themes, cohesion, members)
            created_insights.append(item)
        return created_insights

    async def _synthesize_single_cluster(
        self,
        label: str,
        themes: list[str],
        cohesion: float,
        members: list[dict[str, Any]],
    ) -> dict[str, Any]:
        start = time.perf_counter()
        blocks: list[str] = []
        citations: list[dict[str, Any]] = []
        for idx, note in enumerate(members, start=1):
            excerpt = note["raw_content"][:1600].strip()
            blocks.append(f"[{idx}] {note['title']} ({note['relative_path']})\n{excerpt}")
            citations.append(
                {
                    "index": idx,
                    "note_id": note["id"],
                    "title": note["title"],
                    "relative_path": note["relative_path"],
                    "chunk_id": f"{note['id']}::centroid",
                    "chunk_index": 0,
                    "heading_path": "",
                    "page_number": None,
                    "score": cohesion,
                    "snippet": excerpt[:240],
                }
            )

        user_prompt = (
            f"TOPIC CLUSTER: {label}\n"
            f"NOTES ({len(members)}):\n\n"
            + "\n\n---\n\n".join(blocks)
            + "\n\nWrite a grounded cross-note insight summary citing notes as [1], [2], etc."
        )
        llm_resp = await self._llm_gateway.complete(
            LLMRequest(
                messages=[
                    LLMMessage(role="system", content=_INSIGHT_SYSTEM_PROMPT),
                    LLMMessage(role="user", content=user_prompt),
                ],
                temperature=0.25,
                max_tokens=900,
            )
        )
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        insight_id = str(uuid.uuid4())
        now = _utc_now_iso()
        note_ids = [m["id"] for m in members]

        async with self._db.connection() as conn:
            await conn.execute(
                """
                INSERT INTO insights (
                    id, cluster_label, summary_markdown, key_themes_json,
                    note_ids_json, citations_json, cohesion_score,
                    provider_used, model_used, is_local_only, latency_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    insight_id,
                    label,
                    llm_resp.content,
                    json.dumps(themes),
                    json.dumps(note_ids),
                    json.dumps(citations),
                    cohesion,
                    llm_resp.provider_used,
                    llm_resp.model_used,
                    1 if llm_resp.is_local_only else 0,
                    latency_ms,
                    now,
                ),
            )
            await conn.commit()

        return {
            "id": insight_id,
            "cluster_label": label,
            "summary_markdown": llm_resp.content,
            "key_themes": themes,
            "note_ids": note_ids,
            "citations": citations,
            "cohesion_score": cohesion,
            "provider_used": llm_resp.provider_used,
            "model_used": llm_resp.model_used,
            "is_local_only": llm_resp.is_local_only,
            "latency_ms": latency_ms,
            "created_at": now,
        }

    async def list_insights(self, *, limit: int = 50) -> list[dict[str, Any]]:
        safe_limit = max(1, min(limit, 200))
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT * FROM insights
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (safe_limit,),
            )
            rows = await cur.fetchall()

        return [
            {
                "id": str(r["id"]),
                "cluster_label": str(r["cluster_label"]),
                "summary_markdown": str(r["summary_markdown"]),
                "key_themes": json.loads(str(r["key_themes_json"] or "[]")),
                "note_ids": json.loads(str(r["note_ids_json"] or "[]")),
                "citations": json.loads(str(r["citations_json"] or "[]")),
                "cohesion_score": float(r["cohesion_score"]),
                "provider_used": str(r["provider_used"]),
                "model_used": str(r["model_used"]),
                "is_local_only": bool(r["is_local_only"]),
                "latency_ms": float(r["latency_ms"]),
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    async def delete_insight(self, insight_id: str) -> None:
        async with self._db.connection() as conn:
            cur = await conn.execute("DELETE FROM insights WHERE id = ?", (insight_id,))
            await conn.commit()
            if cur.rowcount == 0:
                raise NoteNotFoundError(f"Insight '{insight_id}' not found.")
