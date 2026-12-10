from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import aiosqlite

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    relative_path TEXT NOT NULL UNIQUE,
    source_origin_path TEXT,
    file_type TEXT NOT NULL CHECK(file_type IN ('md', 'pdf', 'txt')),
    raw_content TEXT NOT NULL,
    frontmatter_json TEXT NOT NULL DEFAULT '{}',
    word_count INTEGER NOT NULL DEFAULT 0,
    char_count INTEGER NOT NULL DEFAULT 0,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL,
    indexed_hash TEXT,
    pending_hash TEXT,
    index_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(index_status IN ('pending', 'indexing', 'indexed', 'failed', 'deleting')),
    last_index_error TEXT,
    warnings_json TEXT NOT NULL DEFAULT '[]',
    source_hash TEXT,
    last_imported_hash TEXT,
    managed_hash TEXT NOT NULL,
    sync_status TEXT NOT NULL DEFAULT 'managed_only'
        CHECK(sync_status IN (
            'managed_only', 'synced', 'local_modified', 'conflict', 'source_missing'
        )),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_index_status ON notes(index_status);
CREATE INDEX IF NOT EXISTS idx_notes_sync_status ON notes(sync_status);
CREATE INDEX IF NOT EXISTS idx_notes_source_origin ON notes(source_origin_path);
CREATE INDEX IF NOT EXISTS idx_notes_title_lower ON notes(LOWER(title));

CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (note_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tag);

CREATE TABLE IF NOT EXISTS note_wikilinks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    target_title TEXT NOT NULL,
    alias TEXT,
    heading TEXT,
    resolved_target_note_id TEXT REFERENCES notes(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_wikilinks_source ON note_wikilinks(source_note_id);
CREATE INDEX IF NOT EXISTS idx_wikilinks_target ON note_wikilinks(resolved_target_note_id);

CREATE TABLE IF NOT EXISTS note_chunks_meta (
    chunk_id TEXT PRIMARY KEY,
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    content_hash TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    heading_path TEXT NOT NULL DEFAULT '',
    start_char INTEGER NOT NULL DEFAULT 0,
    end_char INTEGER NOT NULL DEFAULT 0,
    page_number INTEGER,
    text TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_note_hash ON note_chunks_meta(note_id, content_hash);

CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    note_id UNINDEXED,
    title,
    body,
    tags,
    tokenize='porter unicode61'
);

CREATE TABLE IF NOT EXISTS qa_history (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    citations_json TEXT NOT NULL DEFAULT '[]',
    cited_indices_json TEXT NOT NULL DEFAULT '[]',
    grounded INTEGER NOT NULL DEFAULT 1,
    refused INTEGER NOT NULL DEFAULT 0,
    refusal_reason TEXT,
    provider_used TEXT NOT NULL,
    model_used TEXT NOT NULL,
    is_local_only INTEGER NOT NULL DEFAULT 0,
    latency_ms REAL NOT NULL DEFAULT 0.0,
    retrieval_latency_ms REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_qa_history_created ON qa_history(created_at DESC);

CREATE TABLE IF NOT EXISTS note_connections (
    id TEXT PRIMARY KEY,
    note_a_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    note_b_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    similarity REAL NOT NULL,
    stratum TEXT NOT NULL CHECK(stratum IN ('high', 'medium', 'borderline')),
    has_wikilink INTEGER NOT NULL DEFAULT 0,
    shared_tags_json TEXT NOT NULL DEFAULT '[]',
    explanation TEXT,
    explanation_provider TEXT,
    explanation_model TEXT,
    explanation_is_local INTEGER NOT NULL DEFAULT 0,
    explanation_hashes TEXT,
    user_rating INTEGER CHECK(user_rating IS NULL OR (user_rating >= 1 AND user_rating <= 5)),
    rating_note TEXT,
    rated_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(note_a_id, note_b_id)
);

CREATE INDEX IF NOT EXISTS idx_connections_sim ON note_connections(similarity DESC);
CREATE INDEX IF NOT EXISTS idx_connections_stratum ON note_connections(stratum);

CREATE TABLE IF NOT EXISTS insights (
    id TEXT PRIMARY KEY,
    cluster_label TEXT NOT NULL,
    summary_markdown TEXT NOT NULL,
    key_themes_json TEXT NOT NULL DEFAULT '[]',
    note_ids_json TEXT NOT NULL DEFAULT '[]',
    citations_json TEXT NOT NULL DEFAULT '[]',
    cohesion_score REAL NOT NULL DEFAULT 0.0,
    provider_used TEXT NOT NULL,
    model_used TEXT NOT NULL,
    is_local_only INTEGER NOT NULL DEFAULT 0,
    latency_ms REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_insights_created ON insights(created_at DESC);

CREATE TABLE IF NOT EXISTS eval_questions (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'conceptual'
        CHECK(category IN ('conceptual', 'factual', 'multi_note', 'paraphrase', 'out_of_vault')),
    expected_note_ids_json TEXT NOT NULL DEFAULT '[]',
    ground_truth_locked_at TEXT,
    assigned_timing_order TEXT NOT NULL DEFAULT 'manual_first'
        CHECK(assigned_timing_order IN ('manual_first', 'ai_first')),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_questions_locked ON eval_questions(ground_truth_locked_at);

CREATE TABLE IF NOT EXISTS eval_runs (
    id TEXT PRIMARY KEY,
    run_type TEXT NOT NULL DEFAULT 'retrieval'
        CHECK(run_type IN ('retrieval', 'refusal')),
    top_k INTEGER NOT NULL DEFAULT 10,
    question_count INTEGER NOT NULL DEFAULT 0,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    details_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_runs_created ON eval_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS eval_groundedness_reviews (
    id TEXT PRIMARY KEY,
    eval_question_id TEXT REFERENCES eval_questions(id) ON DELETE SET NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    refused INTEGER NOT NULL DEFAULT 0,
    expected_refusal INTEGER NOT NULL DEFAULT 0,
    provider_used TEXT NOT NULL DEFAULT 'none',
    model_used TEXT NOT NULL DEFAULT 'unknown',
    citations_json TEXT NOT NULL DEFAULT '[]',
    claims_json TEXT NOT NULL DEFAULT '[]',
    reviewer_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_grounded_created ON eval_groundedness_reviews(created_at DESC);

CREATE TABLE IF NOT EXISTS eval_timing_trials (
    id TEXT PRIMARY KEY,
    eval_question_id TEXT NOT NULL REFERENCES eval_questions(id) ON DELETE CASCADE,
    order_used TEXT NOT NULL CHECK(order_used IN ('manual_first', 'ai_first')),
    manual_seconds REAL NOT NULL CHECK(manual_seconds >= 0),
    ai_seconds REAL NOT NULL CHECK(ai_seconds >= 0),
    manual_found INTEGER NOT NULL DEFAULT 1,
    ai_found INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_timing_question ON eval_timing_trials(eval_question_id);
"""


class Database:
    """Async SQLite + FTS5 persistence helper with WAL mode and FK enforcement."""

    def __init__(self, db_path: Path) -> None:
        self._db_path = Path(db_path)

    @property
    def db_path(self) -> Path:
        return self._db_path

    async def initialize(self) -> None:
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        async with self.connection() as conn:
            await conn.executescript(SCHEMA_SQL)
            cur = await conn.execute("PRAGMA table_info(qa_history)")
            cols = {str(row["name"]) for row in await cur.fetchall()}
            if "session_id" not in cols:
                await conn.execute("ALTER TABLE qa_history ADD COLUMN session_id TEXT")
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_qa_history_session "
                "ON qa_history(session_id, created_at ASC)"
            )
            await conn.commit()

    @asynccontextmanager
    async def connection(self) -> AsyncIterator[aiosqlite.Connection]:
        conn = await aiosqlite.connect(self._db_path)
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("PRAGMA journal_mode=WAL;")
            await conn.execute("PRAGMA foreign_keys=ON;")
            await conn.execute("PRAGMA busy_timeout=5000;")
            yield conn
        finally:
            await conn.close()
