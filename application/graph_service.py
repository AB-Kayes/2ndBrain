from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np

from config.settings import Settings
from infra.database import Database
from ports.vector_store import VectorStore


class GraphService:
    """Builds typed 2D knowledge graph payloads combining [[wikilinks]] and semantic edges."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        vector_store: VectorStore,
    ) -> None:
        self._settings = settings
        self._db = db
        self._vector_store = vector_store

    async def build_graph(
        self,
        *,
        semantic_threshold: float | None = None,
        include_semantic: bool = True,
        include_wikilinks: bool = True,
        tag: str | None = None,
        max_semantic_edges_per_node: int = 4,
    ) -> dict[str, Any]:
        eff_threshold = (
            float(semantic_threshold)
            if semantic_threshold is not None
            else float(self._settings.connection_similarity_threshold)
        )
        norm_tag = tag.strip().lstrip("#").lower() if tag else None

        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, title, relative_path, file_type, word_count,
                       chunk_count, indexed_hash
                FROM notes
                WHERE index_status != 'deleting'
                ORDER BY title ASC
                """
            )
            note_rows = await cur.fetchall()

            tcur = await conn.execute("SELECT note_id, tag FROM note_tags ORDER BY tag ASC")
            tags_map: dict[str, list[str]] = {}
            for tr in await tcur.fetchall():
                tags_map.setdefault(str(tr["note_id"]), []).append(str(tr["tag"]))

            wl_cur = await conn.execute(
                """
                SELECT source_note_id, resolved_target_note_id
                FROM note_wikilinks
                WHERE resolved_target_note_id IS NOT NULL
                """
            )
            wl_rows = await wl_cur.fetchall()

        nodes_by_id: dict[str, dict[str, Any]] = {}
        tag_counter: Counter[str] = Counter()
        for r in note_rows:
            nid = str(r["id"])
            note_tags = tags_map.get(nid, [])
            if norm_tag and norm_tag not in note_tags:
                continue
            primary_tag = note_tags[0] if note_tags else "untagged"
            tag_counter[primary_tag] += 1
            nodes_by_id[nid] = {
                "id": nid,
                "title": str(r["title"]),
                "relative_path": str(r["relative_path"]),
                "file_type": str(r["file_type"]),
                "word_count": int(r["word_count"]),
                "chunk_count": int(r["chunk_count"]),
                "indexed_hash": r["indexed_hash"],
                "tags": note_tags,
                "primary_tag": primary_tag,
                "degree": 0,
            }

        edge_map: dict[tuple[str, str], dict[str, Any]] = {}

        # 1. Explicit [[wikilink]] edges
        if include_wikilinks:
            for wr in wl_rows:
                s_id = str(wr["source_note_id"])
                t_id = str(wr["resolved_target_note_id"])
                if s_id == t_id or s_id not in nodes_by_id or t_id not in nodes_by_id:
                    continue
                pair = (s_id, t_id) if s_id < t_id else (t_id, s_id)
                if pair not in edge_map:
                    edge_map[pair] = {
                        "source": pair[0],
                        "target": pair[1],
                        "edge_type": "wikilink",
                        "has_wikilink": True,
                        "similarity": None,
                        "weight": 1.0,
                    }

        # 2. Semantic centroid similarity edges (strictly active indexed_hash!)
        if include_semantic and len(nodes_by_id) >= 2:
            raw_centroids = await self._vector_store.get_all_centroids()
            active_vecs: dict[str, np.ndarray] = {}
            for c in raw_centroids:
                nid = str(c.get("note_id", ""))
                chash = str(c.get("content_hash", ""))
                emb = c.get("embedding") or []
                node = nodes_by_id.get(nid)
                if node is None or not node["indexed_hash"] or chash != str(node["indexed_hash"]):
                    continue
                if not emb:
                    continue
                vec = np.asarray(emb, dtype=np.float32)
                norm = float(np.linalg.norm(vec))
                if norm > 0:
                    active_vecs[nid] = vec / norm

            vec_ids = sorted(active_vecs.keys())
            if len(vec_ids) >= 2:
                mat = np.stack([active_vecs[nid] for nid in vec_ids], axis=0)
                sim_matrix = mat @ mat.T
                per_node_cap = max(1, min(max_semantic_edges_per_node, 15))
                selected_sem_pairs: dict[tuple[str, str], float] = {}

                for i, id_a in enumerate(vec_ids):
                    neighbors: list[tuple[float, str]] = []
                    for j, id_b in enumerate(vec_ids):
                        if i == j:
                            continue
                        score = float(sim_matrix[i, j])
                        if score >= eff_threshold:
                            neighbors.append((score, id_b))
                    neighbors.sort(key=lambda item: item[0], reverse=True)
                    for score, id_b in neighbors[:per_node_cap]:
                        pair = (id_a, id_b) if id_a < id_b else (id_b, id_a)
                        prev = selected_sem_pairs.get(pair)
                        if prev is None or score > prev:
                            selected_sem_pairs[pair] = round(max(-1.0, min(1.0, score)), 4)

                for pair, score in selected_sem_pairs.items():
                    existing = edge_map.get(pair)
                    if existing is not None:
                        existing["edge_type"] = "both"
                        existing["similarity"] = score
                        existing["weight"] = max(float(existing["weight"]), score)
                    else:
                        edge_map[pair] = {
                            "source": pair[0],
                            "target": pair[1],
                            "edge_type": "semantic",
                            "has_wikilink": False,
                            "similarity": score,
                            "weight": score,
                        }

        edges = list(edge_map.values())
        for e in edges:
            nodes_by_id[e["source"]]["degree"] += 1
            nodes_by_id[e["target"]]["degree"] += 1

        # Remove internal indexed_hash before serializing
        nodes = [
            {k: v for k, v in node.items() if k != "indexed_hash"}
            for node in nodes_by_id.values()
        ]
        wikilink_count = sum(1 for e in edges if e["edge_type"] == "wikilink")
        semantic_count = sum(1 for e in edges if e["edge_type"] == "semantic")
        hybrid_count = sum(1 for e in edges if e["edge_type"] == "both")
        isolated_count = sum(1 for n in nodes if n["degree"] == 0)

        return {
            "nodes": nodes,
            "edges": edges,
            "stats": {
                "node_count": len(nodes),
                "edge_count": len(edges),
                "wikilink_edges": wikilink_count,
                "semantic_edges": semantic_count,
                "hybrid_edges": hybrid_count,
                "isolated_nodes": isolated_count,
                "semantic_threshold": round(eff_threshold, 4),
                "top_tags": [
                    {"tag": t, "count": c} for t, c in tag_counter.most_common(12)
                ],
            },
        }
