from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal


@dataclass
class WikilinkRef:
    target_title: str
    alias: str | None = None
    heading: str | None = None


@dataclass
class ParsedDocument:
    title: str
    file_type: Literal["md", "pdf", "txt"]
    raw_content: str
    body_text: str
    frontmatter: dict[str, Any] = field(default_factory=dict)
    tags: list[str] = field(default_factory=list)
    wikilinks: list[WikilinkRef] = field(default_factory=list)
    word_count: int = 0
    char_count: int = 0
    warnings: list[str] = field(default_factory=list)
    pages: list[tuple[int, str]] = field(default_factory=list)


@dataclass
class NoteChunk:
    chunk_id: str
    note_id: str
    content_hash: str
    chunk_index: int
    text: str
    heading_path: str = ""
    start_char: int = 0
    end_char: int = 0
    page_number: int | None = None


@dataclass
class VectorChunkHit:
    chunk_id: str
    note_id: str
    content_hash: str
    chunk_index: int
    text: str
    score: float
    heading_path: str = ""
    page_number: int | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass
class SearchHit:
    note_id: str
    title: str
    relative_path: str
    file_type: str
    score: float
    snippet: str
    chunk_index: int | None = None
    heading_path: str = ""
    tags: list[str] = field(default_factory=list)
    engine: Literal["semantic", "keyword"] = "semantic"


@dataclass
class SearchResponseData:
    query: str
    engine: Literal["semantic", "keyword"]
    hits: list[SearchHit]
    latency_ms: float


@dataclass
class SearchCompareData:
    query: str
    semantic: SearchResponseData
    keyword: SearchResponseData
    overlap_note_ids: list[str]
    semantic_only_note_ids: list[str]
    keyword_only_note_ids: list[str]


@dataclass
class SyncPreviewItem:
    relative_path: str
    source_origin_path: str
    action: Literal[
        "new",
        "update",
        "unchanged",
        "local_preserved",
        "conflict",
        "source_missing",
        "skipped",
    ]
    note_id: str | None = None
    source_hash: str | None = None
    last_imported_hash: str | None = None
    managed_hash: str | None = None
    reason: str | None = None


@dataclass
class SyncPreviewResult:
    preview_token: str
    source_path: str
    vault_name: str
    items: list[SyncPreviewItem]
    counts: dict[str, int]
    expires_at: str


@dataclass
class ReconcileReport:
    registered_orphan_files: int = 0
    missing_managed_files: int = 0
    reindexed_notes: int = 0
    failed_notes: int = 0
    completed_deletes: int = 0
    purged_orphan_chunks: int = 0
    purged_orphan_centroids: int = 0


@dataclass
class LLMMessage:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass
class LLMRequest:
    messages: list[LLMMessage]
    model: str | None = None
    temperature: float | None = 0.2
    max_tokens: int | None = 1500
    json_mode: bool = False
    reasoning_effort: str | None = None


@dataclass
class LLMResponse:
    content: str
    provider_used: str
    model_used: str
    is_local_only: bool
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0


@dataclass
class StreamChunk:
    delta: str
    is_final: bool = False
    provider_used: str = ""
    model_used: str = ""
    is_local_only: bool = False


@dataclass
class CitationItem:
    index: int
    note_id: str
    title: str
    relative_path: str
    chunk_id: str
    chunk_index: int
    heading_path: str
    page_number: int | None
    score: float
    snippet: str


@dataclass
class RAGAnswer:
    question_id: str | None
    question: str
    answer: str
    grounded: bool
    refused: bool
    refusal_reason: str | None
    citations: list[CitationItem]
    cited_indices: list[int]
    provider_used: str
    model_used: str
    is_local_only: bool
    latency_ms: float
    retrieval_latency_ms: float
    created_at: str
    session_id: str | None = None
