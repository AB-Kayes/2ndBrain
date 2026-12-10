from __future__ import annotations

import hashlib
import json
import math
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from adapters.llm.resilient_gateway import ModelCandidate, ResilientLLMGateway
from config.settings import Settings
from domain.errors import TransientLLMError
from domain.models import LLMRequest, LLMResponse, NoteChunk, StreamChunk
from main import create_app

AUTH_HEADERS = {
    "Origin": "http://localhost:3000",
    "X-SecondBrain-Request": "1",
}


class DeterministicTopicEmbedder:
    """Fast local test embedder mapping known semantic domains to clean orthogonal axes."""

    def __init__(self) -> None:
        self._axes = [
            ("database", "postgres", "sqlite", "fts5", "index", "wal", "chromadb", "vector"),
            ("sleep", "circadian", "melatonin", "caffeine", "rem", "nap"),
            ("rust", "borrow", "lifetime", "ownership", "memory", "compiler"),
            ("gardening", "tomato", "compost", "soil", "pruning", "watering"),
        ]

    @property
    def model_name(self) -> str:
        return "test-topic-embedder"

    @property
    def dimensions(self) -> int:
        return len(self._axes) + 2

    def _embed_one(self, text: str) -> list[float]:
        lowered = text.lower()
        vec = [0.0] * self.dimensions
        matched_axis = False
        for idx, terms in enumerate(self._axes):
            hits = sum(1 for term in terms if term in lowered)
            if hits > 0:
                vec[idx] = float(hits)
                matched_axis = True
        if not matched_axis:
            # Place completely unrelated text on orthogonal fallback axes using hash
            digest = hashlib.sha256(lowered.encode("utf-8")).digest()
            vec[-2] = float(digest[0] % 10 + 1)
            vec[-1] = float(digest[1] % 10 + 1)
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t) for t in texts]


class RecordingLLMGateway:
    """Test LLMGateway tracking calls and supporting configurable completion/stream behavior."""

    def __init__(
        self,
        *,
        provider: str = "groq",
        model: str = "openai/gpt-oss-20b",
        is_local: bool = False,
        reply: str = "SQLite WAL and ChromaDB versioned hashes keep search consistent [1].",
        stream_tokens: list[str] | None = None,
        fail_after_first_token: bool = False,
    ) -> None:
        self._provider = provider
        self._model = model
        self._is_local = is_local
        self._reply = reply
        self._stream_tokens = stream_tokens or ["SQLite WAL ", "keeps search consistent [1]."]
        self._fail_after_first_token = fail_after_first_token
        self.calls: list[LLMRequest] = []

    @property
    def provider_name(self) -> str:
        return self._provider

    @property
    def is_local(self) -> bool:
        return self._is_local

    async def complete(self, request: LLMRequest) -> LLMResponse:
        self.calls.append(request)
        return LLMResponse(
            content=self._reply,
            provider_used=self._provider,
            model_used=self._model,
            is_local_only=self._is_local,
            input_tokens=50,
            output_tokens=20,
            latency_ms=12.5,
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[StreamChunk]:
        self.calls.append(request)
        for idx, tok in enumerate(self._stream_tokens):
            yield StreamChunk(
                delta=tok,
                is_final=(idx == len(self._stream_tokens) - 1 and not self._fail_after_first_token),
                provider_used=self._provider,
                model_used=self._model,
                is_local_only=self._is_local,
            )
            if self._fail_after_first_token and idx == 0:
                raise TransientLLMError("Simulated disconnect mid-stream")

    async def list_available_models(self) -> list[str]:
        return [self._model]


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    tmp_path.mkdir(parents=True, exist_ok=True)
    env_file = tmp_path / ".env"
    env_file.write_text("# Test env\nBACKEND_PORT=8001\nGROQ_API_KEY=\n", encoding="utf-8")
    defaults: dict[str, Any] = {
        "environment": "test",
        "env_file_path": env_file,
        "data_dir": tmp_path / "data",
        "vault_dir": tmp_path / "data" / "vault",
        "chroma_dir": tmp_path / "data" / "chroma",
        "sqlite_path": tmp_path / "data" / "second_brain.db",
        "runtime_settings_path": tmp_path / "data" / "settings.json",
        "min_rag_similarity": 0.45,
        "groq_api_key": "",
        "gemini_api_key": "",
        "ollama_base_url": "http://127.0.0.1:19999",  # unreachable port for fail-closed tests
    }
    defaults.update(overrides)
    return Settings(**defaults)


def _parse_sse(raw_text: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = ""
        data_line = ""
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_line = line.split(":", 1)[1].strip()
        if event_name and data_line:
            events.append((event_name, json.loads(data_line)))
    return events


def test_rag_cited_answer_history_and_active_hash_filtering(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    llm = RecordingLLMGateway()
    app = create_app(
        settings_override=settings,
        embedder_override=DeterministicTopicEmbedder(),
        llm_gateway_override=llm,
    )

    with TestClient(app) as client:
        # 1. Create note v1 and update to v2 so only v2 hash is active
        created = client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Database Indexing",
                "content": (
                    "# Database\n"
                    "SQLite WAL mode and ChromaDB versioned hashes prevent stale reads."
                ),
            },
        )
        assert created.status_code == 200
        note_id = created.json()["id"]

        # Verify POST /api/v1/settings/test-llm uses active gateway cleanly
        ping = client.post("/api/v1/settings/test-llm", headers=AUTH_HEADERS)
        assert ping.status_code == 200
        assert ping.json()["ok"] is True
        assert ping.json()["provider_used"] == "groq"
        llm.calls.clear()

        # Inject a rogue stale-hash vector directly into ChromaDB to prove RAG ignores it!
        container = app.state.container
        stale_chunk = NoteChunk(
            chunk_id=f"{note_id}::stale_old_hash::chunk_0",
            note_id=note_id,
            content_hash="stale_old_hash",
            chunk_index=0,
            text="OBSOLETE STALE CHUNK THAT MUST NEVER BE CITED IN RAG",
            heading_path="Stale",
        )
        # Use asyncio via TestClient portal by calling ask right after upserting synchronously
        import asyncio

        stale_vec = asyncio.run(
            container.embedder.embed_texts(["database sqlite wal chromadb"])
        )[0]
        asyncio.run(
            container.vector_store.upsert_chunks(
                [stale_chunk],
                [stale_vec],
                {
                    "title": "Database Indexing",
                    "relative_path": "Database Indexing.md",
                    "file_type": "md",
                },
            )
        )

        # 2. Ask grounded question
        resp = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "How do SQLite WAL and ChromaDB prevent stale reads?"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["grounded"] is True
        assert body["refused"] is False
        assert body["cited_indices"] == [1]
        assert body["provider_used"] == "groq"
        assert body["model_used"] == "openai/gpt-oss-20b"
        assert body["is_local_only"] is False
        assert len(body["citations"]) == 1
        assert body["citations"][0]["note_id"] == note_id
        assert "OBSOLETE STALE CHUNK" not in body["citations"][0]["snippet"]
        assert len(llm.calls) == 1
        assert "OBSOLETE STALE CHUNK" not in llm.calls[0].messages[-1].content

        # 3. Verify persisted history + delete
        hist = client.get("/api/v1/rag/history")
        assert hist.status_code == 200
        assert hist.json()["total"] == 1
        qid = body["question_id"]
        deleted = client.delete(f"/api/v1/rag/history/{qid}", headers=AUTH_HEADERS)
        assert deleted.status_code == 200
        assert client.get("/api/v1/rag/history").json()["total"] == 0


def test_rag_refuses_out_of_vault_question_without_calling_llm(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, min_rag_similarity=0.5)
    llm = RecordingLLMGateway()
    app = create_app(
        settings_override=settings,
        embedder_override=DeterministicTopicEmbedder(),
        llm_gateway_override=llm,
    )

    with TestClient(app) as client:
        client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Sleep Science",
                "content": "# Sleep\nCircadian rhythm regulates melatonin and REM cycles.",
            },
        )

        # Ask completely unrelated question (tomato pruning / gardening -> cosine 0.0)
        resp = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "How should I prune tomato plants and prepare garden compost?"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["refused"] is True
        assert body["grounded"] is False
        assert body["citations"] == []
        assert body["provider_used"] == "none"
        assert body["model_used"] == "grounding_gate"
        # Hard NFR-04 guarantee: LLM was NOT called at all!
        assert len(llm.calls) == 0


def test_rag_sse_streaming_and_mid_stream_interruption_boundary(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    llm = RecordingLLMGateway(stream_tokens=["Circadian ", "rhythm helps sleep [1]."])
    app = create_app(
        settings_override=settings,
        embedder_override=DeterministicTopicEmbedder(),
        llm_gateway_override=llm,
    )

    with TestClient(app) as client:
        client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Sleep Notes",
                "content": "# Sleep\nCircadian rhythm aligns melatonin secretion.",
            },
        )

        stream_resp = client.post(
            "/api/v1/rag/ask/stream",
            headers=AUTH_HEADERS,
            json={"question": "What does circadian rhythm regulate for sleep?"},
        )
        assert stream_resp.status_code == 200
        assert stream_resp.headers["content-type"].startswith("text/event-stream")
        events = _parse_sse(stream_resp.text)
        event_names = [e[0] for e in events]
        assert event_names == ["citations", "token", "token", "done"]
        assert events[-1][1]["answer"] == "Circadian rhythm helps sleep [1]."
        assert events[-1][1]["cited_indices"] == [1]

    # Now test mid-stream failure through ResilientLLMGateway (must NOT switch provider!)
    broken_primary = RecordingLLMGateway(
        provider="groq",
        model="openai/gpt-oss-20b",
        stream_tokens=["First token ", "never reached"],
        fail_after_first_token=True,
    )
    fallback_secondary = RecordingLLMGateway(
        provider="gemini",
        model="gemini-3.5-flash-lite",
        stream_tokens=["SHOULD NEVER APPEAR"],
    )
    resilient = ResilientLLMGateway(
        adapters_by_provider={"groq": broken_primary, "gemini": fallback_secondary},
        candidates=[
            ModelCandidate(
                provider="groq", model="openai/gpt-oss-20b", priority=1, max_immediate_retries=0
            ),
            ModelCandidate(
                provider="gemini",
                model="gemini-3.5-flash-lite",
                priority=2,
                max_immediate_retries=0,
            ),
        ],
    )
    app2 = create_app(
        settings_override=_make_settings(tmp_path / "run2"),
        embedder_override=DeterministicTopicEmbedder(),
        llm_gateway_override=resilient,
    )
    with TestClient(app2) as client2:
        client2.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Rust Memory",
                "content": "# Rust\nOwnership and borrow checker guarantee memory safety.",
            },
        )
        err_resp = client2.post(
            "/api/v1/rag/ask/stream",
            headers=AUTH_HEADERS,
            json={"question": "How does Rust borrow checker work for memory?"},
        )
        assert err_resp.status_code == 200
        err_events = _parse_sse(err_resp.text)
        assert [e[0] for e in err_events] == ["citations", "token", "error"]
        assert err_events[-1][1]["code"] == "stream_interrupted"
        assert err_events[-1][1]["provider_used"] == "groq"
        assert len(fallback_secondary.calls) == 0


def test_settings_secret_isolation_and_local_only_enforcement(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    app = create_app(
        settings_override=settings,
        embedder_override=DeterministicTopicEmbedder(),
    )

    secret_val = "gsk_super_secret_test_token_987654321"
    with TestClient(app) as client:
        # 1. GET /api/v1/settings returns booleans only
        initial = client.get("/api/v1/settings")
        assert initial.status_code == 200
        assert initial.json()["groq_api_key_configured"] is False
        assert "groq_api_key" not in initial.json()

        # 2. Attempting to pass a secret to PUT /api/v1/settings must fail 400
        bad_put = client.put(
            "/api/v1/settings",
            headers=AUTH_HEADERS,
            json={"groq_api_key": secret_val},
        )
        assert bad_put.status_code == 400

        # 3. Write-only PUT /api/v1/settings/secrets writes atomically to .env only
        sec_resp = client.put(
            "/api/v1/settings/secrets",
            headers=AUTH_HEADERS,
            json={"groq_api_key": secret_val},
        )
        assert sec_resp.status_code == 200
        assert sec_resp.json()["groq_api_key_configured"] is True
        assert secret_val not in sec_resp.text

        # Verify .env contains secret and preserves comment/other lines
        env_text = settings.env_file_path.read_text(encoding="utf-8")
        assert "# Test env" in env_text
        assert "BACKEND_PORT=8001" in env_text
        assert f"GROQ_API_KEY={secret_val}" in env_text

        # Verify GET /api/v1/settings NEVER returns raw secret
        after_get = client.get("/api/v1/settings")
        assert after_get.status_code == 200
        assert after_get.json()["groq_api_key_configured"] is True
        assert secret_val not in after_get.text

        # 4. Update non-secret settings -> local_only & settings.json stays secret-free
        upd = client.put(
            "/api/v1/settings",
            headers=AUTH_HEADERS,
            json={"privacy_mode": "local_only", "min_rag_similarity": 0.2},
        )
        assert upd.status_code == 200
        assert upd.json()["privacy_mode"] == "local_only"
        settings_json_text = settings.runtime_settings_path.read_text(encoding="utf-8")
        assert secret_val not in settings_json_text
        assert "groq_api_key" not in settings_json_text

        # 5. Add a note and confirm RAG fails closed (HTTP 503) in local_only mode
        # even though a Groq API key is configured!
        client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Database Notes",
                "content": "# Database\nSQLite FTS5 provides fast keyword search.",
            },
        )
        blocked = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "What does SQLite FTS5 provide for database search?"},
        )
        assert blocked.status_code == 503
        assert "local private mode" in blocked.json()["detail"].lower()

        # 6. GET /api/v1/settings/models returns capability flags cleanly
        models_resp = client.get("/api/v1/settings/models")
        assert models_resp.status_code == 200
        models_data = models_resp.json()
        assert models_data["privacy_mode"] == "local_only"
        assert any(
            m["model_id"] == "gemini-3.5-flash-lite" and m["supports_temperature"] is False
            for m in models_data["models"]
        )


def test_rag_hybrid_fts5_rescues_exact_term_below_semantic_threshold(tmp_path: Path) -> None:
    """Exact proper-noun/identifier terms found by FTS5 must not be falsely refused."""
    settings = _make_settings(tmp_path)
    settings.min_rag_similarity = 0.45  # Pure semantic score for 'AutoPings' is 0.0 (< 0.45)
    app = create_app(
        settings_override=settings,
        reconcile_on_startup=False,
        warm_embedder=False,
        embedder_override=DeterministicTopicEmbedder(),
    )
    gateway = RecordingLLMGateway(
        reply="AutoPings is configured as the messaging sender identity [1]."
    )

    with TestClient(app) as client:
        app.state.container.rag_service.set_llm_gateway(gateway)
        client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Messaging API Reference",
                "content": (
                    "# SQLite Config\nfromName = AutoPings\n"
                    "fromAddress = support@autopings.com"
                ),
            },
        )
        # FTS5 rescues exact proper noun "autopings" despite high semantic threshold
        rescued = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "Explain what AutoPings is", "save_history": False},
        )
        assert rescued.status_code == 200
        body = rescued.json()
        assert body["refused"] is False
        assert body["grounded"] is True
        assert len(body["citations"]) >= 1
        assert len(gateway.calls) == 1

        # Completely unrelated out-of-vault query still gets refused with zero LLM call
        refused = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "How do I bake French croissants?", "save_history": False},
        )
        assert refused.status_code == 200
        assert refused.json()["refused"] is True
        assert len(gateway.calls) == 1


def test_rag_session_memory_persists_across_turns(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    settings.min_rag_similarity = 0.45
    app = create_app(
        settings_override=settings,
        reconcile_on_startup=False,
        warm_embedder=False,
        embedder_override=DeterministicTopicEmbedder(),
    )
    gateway = RecordingLLMGateway(
        reply="AutoPings handles outbound alerts [1]."
    )
    with TestClient(app) as client:
        app.state.container.rag_service.set_llm_gateway(gateway)
        client.post(
            "/api/v1/notes",
            headers=AUTH_HEADERS,
            json={
                "title": "Messaging API Reference",
                "content": "# Config\nfromName = AutoPings\nfromAddress = support@autopings.com",
            },
        )
        t1 = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "What is AutoPings?", "session_id": "sess-1"},
        )
        assert t1.status_code == 200
        assert t1.json()["session_id"] == "sess-1"

        t2 = client.post(
            "/api/v1/rag/ask",
            headers=AUTH_HEADERS,
            json={"question": "Tell me more", "session_id": "sess-1"},
        )
        assert t2.status_code == 200
        assert t2.json()["session_id"] == "sess-1"

        # Second LLM call includes system + turn1 user + turn1 assistant + turn2 user
        assert len(gateway.calls) == 2
        second_messages = gateway.calls[1].messages
        assert [m.role for m in second_messages] == ["system", "user", "assistant", "user"]
        assert "What is AutoPings?" in second_messages[1].content
        assert "AutoPings handles outbound alerts [1]." in second_messages[2].content

        hist = client.get("/api/v1/rag/history", headers=AUTH_HEADERS)
        assert hist.status_code == 200
        assert len([i for i in hist.json()["items"] if i["session_id"] == "sess-1"]) == 2

        del_sess = client.delete("/api/v1/rag/sessions/sess-1", headers=AUTH_HEADERS)
        assert del_sess.status_code == 200
        assert del_sess.json()["deleted_count"] == 2
