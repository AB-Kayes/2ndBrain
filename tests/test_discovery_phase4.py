from __future__ import annotations

import asyncio
import hashlib
import math
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from config.settings import Settings
from domain.models import LLMRequest, LLMResponse, StreamChunk
from main import create_app

AUTH_HEADERS = {
    "Origin": "http://localhost:3000",
    "X-SecondBrain-Request": "1",
}


class ClusterTopicEmbedder:
    """Deterministic embedder separating topics clearly for connections/clusters/graph tests."""

    def __init__(self) -> None:
        self._axes = [
            ("sqlite", "wal", "chromadb", "vector", "fts5", "index", "database"),
            ("sleep", "circadian", "melatonin", "rem", "caffeine", "nap"),
            ("rust", "ownership", "borrow", "lifetime", "compiler"),
        ]

    @property
    def model_name(self) -> str:
        return "test-cluster-embedder"

    @property
    def dimensions(self) -> int:
        return len(self._axes) + 2

    def _embed_one(self, text: str) -> list[float]:
        lowered = text.lower()
        vec = [0.0] * self.dimensions
        hit_any = False
        for idx, words in enumerate(self._axes):
            cnt = sum(1 for w in words if w in lowered)
            if cnt > 0:
                vec[idx] = float(cnt)
                hit_any = True
        if not hit_any:
            digest = hashlib.sha256(lowered.encode("utf-8")).digest()
            vec[-2] = float(digest[0] % 10 + 1)
            vec[-1] = float(digest[1] % 10 + 1)
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t) for t in texts]


class CountingLLMGateway:
    def __init__(self) -> None:
        self.calls: list[LLMRequest] = []

    @property
    def provider_name(self) -> str:
        return "groq"

    @property
    def is_local(self) -> bool:
        return False

    async def complete(self, request: LLMRequest) -> LLMResponse:
        self.calls.append(request)
        return LLMResponse(
            content=(
                "Both notes examine local indexing and storage durability [1][2].\n\n"
                "- Versioned hashes protect retrieval during updates [1].\n"
                "- FTS5 complements vector similarity for exact term lookup [2]."
            ),
            provider_used="groq",
            model_used="openai/gpt-oss-20b",
            is_local_only=False,
            input_tokens=80,
            output_tokens=35,
            latency_ms=18.2,
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        self.calls.append(request)
        yield StreamChunk(delta="ok", is_final=True, provider_used="groq", model_used="stub")

    async def list_available_models(self) -> list[str]:
        return ["openai/gpt-oss-20b"]


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    tmp_path.mkdir(parents=True, exist_ok=True)
    env_file = tmp_path / ".env"
    env_file.write_text("BACKEND_PORT=8001\n", encoding="utf-8")
    defaults: dict[str, Any] = {
        "environment": "test",
        "env_file_path": env_file,
        "data_dir": tmp_path / "data",
        "vault_dir": tmp_path / "data" / "vault",
        "chroma_dir": tmp_path / "data" / "chroma",
        "sqlite_path": tmp_path / "data" / "second_brain.db",
        "runtime_settings_path": tmp_path / "data" / "settings.json",
        "connection_similarity_threshold": 0.45,
        "ollama_base_url": "http://127.0.0.1:19999",
    }
    defaults.update(overrides)
    return Settings(**defaults)


def test_connections_caching_ratings_and_active_centroid_filtering(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    llm = CountingLLMGateway()
    app = create_app(
        settings_override=settings,
        embedder_override=ClusterTopicEmbedder(),
        llm_gateway_override=llm,
    )

    with TestClient(app) as client:
        n1 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "SQLite Architecture",
                "content": "# SQLite\nSQLite WAL mode and FTS5 index database notes. #db",
            },
        ).json()
        n2 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Chroma Vector Store",
                "content": "# Vector\nChromaDB vector index pairs with SQLite database hashes. #db",
            },
        ).json()
        n3 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Sleep Circadian Guide",
                "content": "# Sleep\nCircadian rhythm and melatonin guide REM cycles. #health",
            },
        ).json()

        # Inject a rogue stale-hash centroid for Sleep note pointing along the DB axis.
        # Active indexed_hash filtering MUST ignore it so Sleep doesn't falsely link to SQLite!
        container = app.state.container
        db_vec = asyncio.run(container.embedder.embed_texts(["sqlite wal chromadb vector"]))[0]
        asyncio.run(
            container.vector_store.upsert_note_centroid(
                note_id=n3["id"],
                content_hash="stale_corrupted_hash",
                embedding=db_vec,
                metadata={"title": "Sleep Circadian Guide"},
            )
        )

        # 1. Discover hidden connections -> ONLY (n1, n2) should match!
        conn_resp = client.get("/api/v1/connections?hidden_only=true&threshold=0.45")
        assert conn_resp.status_code == 200
        cdata = conn_resp.json()
        assert cdata["total"] == 1
        assert cdata["hidden_count"] == 1
        conn = cdata["items"][0]
        pair_ids = {conn["note_a"]["id"], conn["note_b"]["id"]}
        assert pair_ids == {n1["id"], n2["id"]}
        assert conn["has_wikilink"] is False
        assert "db" in conn["shared_tags"]
        assert conn["stratum"] == "high"

        # 2. On-demand explanation -> invokes LLM once, second call returns cached=True
        exp1 = client.post(f"/api/v1/connections/{conn['id']}/explain", headers=AUTH_HEADERS)
        assert exp1.status_code == 200
        assert exp1.json()["cached"] is False
        assert exp1.json()["explanation_provider"] == "groq"
        assert len(llm.calls) == 1

        exp2 = client.post(f"/api/v1/connections/{conn['id']}/explain", headers=AUTH_HEADERS)
        assert exp2.status_code == 200
        assert exp2.json()["cached"] is True
        assert len(llm.calls) == 1  # Strictly cached!

        # 3. Rate connection 5/5 -> rating persists across recomputes!
        rated = client.put(
            f"/api/v1/connections/{conn['id']}/rating",
            headers=AUTH_HEADERS,
            json={"rating": 5, "rating_note": "Strong architectural pair"},
        )
        assert rated.status_code == 200
        assert rated.json()["user_rating"] == 5

        after_recompute = client.get("/api/v1/connections?recompute=true&threshold=0.45").json()
        assert after_recompute["items"][0]["user_rating"] == 5

        # 4. Edit note n2 to add [[SQLite Architecture]] -> has_wikilink flips True & cache clears
        client.put(
            f"/api/v1/notes/{n2['id']}",
            headers=AUTH_HEADERS,
            json={
                "content": (
                    "# Vector\nChromaDB vector index works with [[SQLite Architecture]] "
                    "and SQLite database hashes. #db"
                )
            },
        )
        after_link = client.get("/api/v1/connections?recompute=true&threshold=0.45").json()
        assert after_link["linked_count"] == 1
        assert after_link["hidden_count"] == 0
        assert after_link["items"][0]["explanation"] is None
        assert after_link["items"][0]["user_rating"] == 5  # User rating preserved!


def test_insights_clustering_synthesis_and_knowledge_graph(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    llm = CountingLLMGateway()
    app = create_app(
        settings_override=settings,
        embedder_override=ClusterTopicEmbedder(),
        llm_gateway_override=llm,
    )

    with TestClient(app) as client:
        n1 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "SQLite WAL",
                "content": "# DB\nSQLite WAL and FTS5 index keep local notes fast. #databases",
            },
        ).json()
        n2 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Chroma Vector Index",
                "content": (
                    "# DB\nChromaDB vector index pairs with [[SQLite WAL]] hashes. #databases"
                ),
            },
        ).json()
        n3 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Sleep Hygiene",
                "content": "# Health\nCircadian rhythm and melatonin govern REM sleep. #health",
            },
        ).json()
        n4 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Rust Lifetimes",
                "content": (
                    "# Systems\nRust ownership and borrow checker verify lifetimes. "
                    "Related to [[Sleep Hygiene]] late-night debugging. #rust"
                ),
            },
        ).json()

        # 1. Local agglomerative cluster preview (zero LLM calls)
        cl_resp = client.get("/api/v1/insights/clusters?distance_threshold=0.55")
        assert cl_resp.status_code == 200
        clusters = cl_resp.json()["clusters"]
        assert len(clusters) == 1
        assert clusters[0]["note_count"] == 2
        assert {n["id"] for n in clusters[0]["notes"]} == {n1["id"], n2["id"]}
        assert len(llm.calls) == 0

        # 2. Generate insight summary -> grounded citations + persisted in SQLite
        gen = client.post(
            "/api/v1/insights/generate",
            headers=AUTH_HEADERS,
            json={"distance_threshold": 0.55, "max_clusters": 3},
        )
        assert gen.status_code == 200
        assert gen.json()["count"] == 1
        insight = gen.json()["generated"][0]
        assert insight["provider_used"] == "groq"
        assert len(insight["citations"]) == 2

        listed = client.get("/api/v1/insights")
        assert listed.status_code == 200
        assert listed.json()["total"] == 1

        deleted = client.delete(f"/api/v1/insights/{insight['id']}", headers=AUTH_HEADERS)
        assert deleted.status_code == 200
        assert client.get("/api/v1/insights").json()["total"] == 0

        # 3. Knowledge Graph -> hybrid 'both' edge (n1-n2) AND pure 'wikilink' edge (n4-n3)
        graph_resp = client.get("/api/v1/graph?semantic_threshold=0.45")
        assert graph_resp.status_code == 200
        gdata = graph_resp.json()
        assert gdata["stats"]["node_count"] == 4
        edge_types_by_pair = {
            frozenset([e["source"], e["target"]]): e["edge_type"] for e in gdata["edges"]
        }
        assert edge_types_by_pair[frozenset([n1["id"], n2["id"]])] == "both"
        assert edge_types_by_pair[frozenset([n3["id"], n4["id"]])] == "wikilink"
