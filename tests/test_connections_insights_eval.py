from __future__ import annotations

import hashlib
import math
from collections.abc import AsyncIterator
from pathlib import Path

from fastapi.testclient import TestClient

from application.evaluation_service import compute_retrieval_metrics
from config.settings import Settings
from domain.models import LLMRequest, LLMResponse, StreamChunk
from main import create_app

AUTH_HEADERS = {
    "Origin": "http://localhost:3000",
    "X-SecondBrain-Request": "1",
}


class EvalEmbedder:
    """Deterministic embedder where conceptual synonyms map tightly to the same axis."""

    def __init__(self) -> None:
        self._axes = [
            (
                "database",
                "sqlite",
                "wal",
                "chromadb",
                "versioned",
                "zero-downtime",
                "atomic",
                "stale",
                "search",
            ),
            ("sleep", "circadian", "melatonin", "rem", "caffeine", "slumber", "rest"),
            ("rust", "ownership", "borrow", "lifetime", "memory", "safety"),
        ]

    @property
    def model_name(self) -> str:
        return "test-eval-embedder"

    @property
    def dimensions(self) -> int:
        return len(self._axes) + 2

    def _embed_one(self, text: str) -> list[float]:
        lowered = text.lower()
        vec = [0.0] * self.dimensions
        hit = False
        for idx, terms in enumerate(self._axes):
            cnt = sum(1 for t in terms if t in lowered)
            if cnt > 0:
                vec[idx] = float(cnt)
                hit = True
        if not hit:
            digest = hashlib.sha256(lowered.encode("utf-8")).digest()
            vec[-2] = float(digest[0] % 10 + 1)
            vec[-1] = float(digest[1] % 10 + 1)
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t) for t in texts]


class StubEvalLLM:
    @property
    def provider_name(self) -> str:
        return "groq"

    @property
    def is_local(self) -> bool:
        return False

    async def complete(self, request: LLMRequest) -> LLMResponse:
        return LLMResponse(
            content=(
                "SQLite WAL and versioned hashes protect search consistency [1]. "
                "This also prevents stale duplicates during updates [1]."
            ),
            provider_used="groq",
            model_used="openai/gpt-oss-20b",
            is_local_only=False,
            latency_ms=14.0,
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        yield StreamChunk(delta="ok", is_final=True, provider_used="groq", model_used="stub")

    async def list_available_models(self) -> list[str]:
        return ["openai/gpt-oss-20b"]


def _make_settings(tmp_path: Path) -> Settings:
    tmp_path.mkdir(parents=True, exist_ok=True)
    env_file = tmp_path / ".env"
    env_file.write_text("BACKEND_PORT=8001\n", encoding="utf-8")
    return Settings(
        environment="test",
        env_file_path=env_file,
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "second_brain.db",
        runtime_settings_path=tmp_path / "data" / "settings.json",
        min_rag_similarity=0.45,
        connection_similarity_threshold=0.45,
    )


def test_retrieval_metric_math_deduplicates_note_ids() -> None:
    # Duplicate note_id entries must be deduplicated at note level before computing rank
    metrics = compute_retrieval_metrics(
        ["n_other", "n_other", "n_target_1", "n_target_2"],
        {"n_target_1", "n_target_2"},
    )
    assert metrics["hit_at_5"] == 1.0
    assert metrics["hit_at_10"] == 1.0
    assert metrics["recall_at_5"] == 1.0
    assert metrics["first_relevant_rank"] == 2
    assert metrics["mrr"] == 0.5


def test_full_section5_evaluation_workflow(tmp_path: Path) -> None:
    app = create_app(
        settings_override=_make_settings(tmp_path),
        embedder_override=EvalEmbedder(),
        llm_gateway_override=StubEvalLLM(),
    )

    with TestClient(app) as client:
        n_db = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Database Consistency",
                "content": (
                    "# DB\nSQLite WAL mode and ChromaDB versioned hashes prevent stale reads."
                ),
            },
        ).json()
        n_db2 = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Zero-Downtime Vectors",
                "content": (
                    "# DB\nAtomic cutover keeps database search live during ChromaDB updates."
                ),
            },
        ).json()
        n_sleep = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Sleep Cycles",
                "content": "# Sleep\nCircadian rhythm and melatonin govern deep REM rest.",
            },
        ).json()

        # 1. Create 3 benchmark questions (2 in-vault + 1 out-of-vault) and verify balanced order
        q1 = client.post(
            "/api/v1/eval/questions",
            headers=AUTH_HEADERS,
            json={
                "question": "How do zero-downtime atomic vector updates prevent stale search?",
                "category": "conceptual",
                "expected_note_ids": [n_db["id"], n_db2["id"]],
                "lock_immediately": False,
            },
        ).json()
        q2 = client.post(
            "/api/v1/eval/questions",
            headers=AUTH_HEADERS,
            json={
                "question": "What regulates nightly slumber and rest cycles?",
                "category": "paraphrase",
                "expected_note_ids": [n_sleep["id"]],
                "lock_immediately": True,
            },
        ).json()
        q3 = client.post(
            "/api/v1/eval/questions",
            headers=AUTH_HEADERS,
            json={
                "question": "How do I bake crusty sourdough bread at 450 degrees?",
                "category": "out_of_vault",
                "expected_note_ids": [],
                "lock_immediately": True,
            },
        ).json()

        # Balanced crossover assignment alternates manual_first / ai_first
        assert q1["assigned_timing_order"] == "manual_first"
        assert q2["assigned_timing_order"] == "ai_first"

        # Editing unlocked q1 works; once locked, editing must be rejected (400)
        assert (
            client.put(
                f"/api/v1/eval/questions/{q1['id']}",
                headers=AUTH_HEADERS,
                json={"notes": "Pre-registered before retrieval run"},
            ).status_code
            == 200
        )
        lock_res = client.post("/api/v1/eval/questions/lock-all", headers=AUTH_HEADERS)
        assert lock_res.status_code == 200
        assert lock_res.json()["locked_count"] == 1

        locked_edit = client.put(
            f"/api/v1/eval/questions/{q1['id']}",
            headers=AUTH_HEADERS,
            json={"question": "Mutated post-hoc question"},
        )
        assert locked_edit.status_code == 400

        # 2. Run deduplicated Semantic vs. FTS5 retrieval benchmark
        run_resp = client.post(
            "/api/v1/eval/retrieval/run",
            headers=AUTH_HEADERS,
            json={"locked_only": True, "top_k": 10},
        )
        assert run_resp.status_code == 200
        run = run_resp.json()
        assert run["question_count"] == 2
        assert run["metrics"]["semantic"]["hit_at_5"] == 1.0
        assert run["metrics"]["semantic"]["mrr"] == 1.0
        # Paraphrase query ("slumber") matches semantically even when FTS5 misses exact term!
        assert run["metrics"]["semantic"]["hit_at_5"] >= run["metrics"]["keyword"]["hit_at_5"]

        # 3. Groundedness claim review + out-of-vault refusal check
        rev_in = client.post(
            "/api/v1/eval/groundedness/run",
            headers=AUTH_HEADERS,
            json={"eval_question_id": q1["id"]},
        ).json()
        assert rev_in["refused"] is False
        assert len(rev_in["claims"]) == 2

        updated_claims = [
            {**rev_in["claims"][0], "verdict": "supported"},
            {**rev_in["claims"][1], "verdict": "uncited"},
        ]
        saved_rev = client.put(
            f"/api/v1/eval/groundedness/{rev_in['id']}",
            headers=AUTH_HEADERS,
            json={"claims": updated_claims, "reviewer_note": "Checked against vault"},
        ).json()
        assert saved_rev["groundedness_rate"] == 0.5

        rev_out = client.post(
            "/api/v1/eval/groundedness/run",
            headers=AUTH_HEADERS,
            json={"eval_question_id": q3["id"]},
        ).json()
        assert rev_out["refused"] is True
        assert rev_out["expected_refusal"] is True
        assert rev_out["refusal_correct"] is True

        # 4. Discover & rate a connection (feeds stratified connection metrics)
        conns = client.get("/api/v1/connections?threshold=0.45").json()["items"]
        assert len(conns) >= 1
        client.put(
            f"/api/v1/connections/{conns[0]['id']}/rating",
            headers=AUTH_HEADERS,
            json={"rating": 4},
        )

        # 5. Record paired randomized timing trials
        t1 = client.post(
            "/api/v1/eval/timing",
            headers=AUTH_HEADERS,
            json={
                "eval_question_id": q1["id"],
                "manual_seconds": 62.5,
                "ai_seconds": 14.5,
            },
        ).json()
        assert t1["order_used"] == "manual_first"
        assert t1["seconds_saved"] == 48.0

        t2 = client.post(
            "/api/v1/eval/timing",
            headers=AUTH_HEADERS,
            json={
                "eval_question_id": q2["id"],
                "manual_seconds": 40.0,
                "ai_seconds": 10.0,
            },
        ).json()
        assert t2["order_used"] == "ai_first"

        # 6. Consolidated Section 5 Summary
        summary = client.get("/api/v1/eval/summary").json()
        assert summary["benchmark"]["total_questions"] == 3
        assert summary["benchmark"]["locked_questions"] == 3
        assert summary["groundedness"]["supported_rate"] == 0.5
        assert summary["groundedness"]["out_of_vault_refusal_rate"] == 1.0
        assert summary["connections"]["rated_count"] == 1
        assert summary["connections"]["mean_rating"] == 4.0
        assert summary["timing"]["trial_count"] == 2
        assert summary["timing"]["manual_first_count"] == 1
        assert summary["timing"]["ai_first_count"] == 1
        assert summary["timing"]["mean_seconds_saved"] == 39.0
