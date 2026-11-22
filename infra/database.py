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
