from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from adapters.embed.sentence_transformer_adapter import SentenceTransformerEmbedAdapter
from config.settings import Settings
from main import create_app

_REAL_EMBEDDER: SentenceTransformerEmbedAdapter | None = None


def _get_shared_minilm() -> SentenceTransformerEmbedAdapter:
    global _REAL_EMBEDDER
    if _REAL_EMBEDDER is None:
        _REAL_EMBEDDER = SentenceTransformerEmbedAdapter(
            model_name="sentence-transformers/all-MiniLM-L6-v2"
        )
    return _REAL_EMBEDDER


def _headers() -> dict[str, str]:
    return {
        "Host": "127.0.0.1:8001",
        "Origin": "http://localhost:3000",
        "X-SecondBrain-Request": "1",
    }


def test_real_minilm_semantic_vs_fts5_keyword_comparison_and_backlinks(tmp_path: Path) -> None:
    settings = Settings(
        environment="test",
        backend_host="127.0.0.1",
        backend_port=8001,
        frontend_port=3000,
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "second_brain.db",
    )
    app = create_app(
        settings_override=settings,
        embedder_override=_get_shared_minilm(),
        warm_embedder=False,
    )

    with TestClient(app) as client:
        # Ingest three diverse notes via REST API
        r1 = client.post(
            "/api/v1/notes",
            headers=_headers(),
            json={
                "title": "Citation Grounding",
                "content": (
                    "Anchoring generated answers strictly to retrieved note excerpts "
                    "reduces model hallucinations and unsupported fabrications. "
                    "See [[Vector Retrieval]] for indexing details. #ai #rag"
                ),
            },
        )
        assert r1.status_code == 200
        note1 = r1.json()

        r2 = client.post(
            "/api/v1/notes",
            headers=_headers(),
            json={
                "title": "Vector Retrieval",
                "content": (
                    "Dense embeddings map semantically similar passages close together in "
                    "cosine space inside ChromaDB. #ai #embeddings"
                ),
            },
        )
        assert r2.status_code == 200
        note2 = r2.json()

        r3 = client.post(
            "/api/v1/notes",
            headers=_headers(),
            json={
                "title": "Sourdough Baking",
                "content": (
                    "Fermenting flour and water with wild yeast produces tangy bread. #cooking"
                ),
            },
        )
        assert r3.status_code == 200

        # Verify wikilink backlink resolution (Citation Grounding -> Vector Retrieval)
        detail2 = client.get(f"/api/v1/notes/{note2['id']}", headers=_headers()).json()
        assert any(bl["note_id"] == note1["id"] for bl in detail2["backlinks"])

        # Conceptual synonym query: zero literal lexical overlap with Sourdough Baking
        cmp_res = client.post(
            "/api/v1/search/compare",
            headers=_headers(),
            json={
                "query": "how to make homemade artisan loaf with starter?",
                "top_k": 3,
            },
        )
        assert cmp_res.status_code == 200
        data = cmp_res.json()
        assert data["semantic"]["hits"][0]["title"] == "Sourdough Baking"
        assert data["semantic"]["hits"][0]["score"] > 0.35
        assert data["semantic"]["hits"][0]["note_id"] in data["semantic_only_note_ids"]
        assert len(data["keyword"]["hits"]) == 0

        # FTS5 punctuation stress test (must never raise sqlite operational error)
        kw_res = client.post(
            "/api/v1/search/keyword",
            headers=_headers(),
            json={"query": 'ChromaDB? (cosine: *space*) "test" -invalid'},
        )
        assert kw_res.status_code == 200
        assert any(h["note_id"] == note2["id"] for h in kw_res.json()["hits"])

        # Tag filter + stats check
        tag_res = client.post(
            "/api/v1/search/semantic",
            headers=_headers(),
            json={"query": "bread", "tag": "cooking"},
        )
        assert tag_res.status_code == 200
        assert len(tag_res.json()["hits"]) == 1
        assert tag_res.json()["hits"][0]["title"] == "Sourdough Baking"

        stats = client.get("/api/v1/stats", headers=_headers()).json()
        assert stats["total_notes"] == 3
        assert stats["indexed_notes"] == 3
        assert stats["chroma_chunks"] >= 3
        assert stats["embedding_dimensions"] == 384
