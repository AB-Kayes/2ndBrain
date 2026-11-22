"""NFR-05 Performance Benchmark Suite on 100 Realistic Markdown Notes.

Run with:
    uv run python tests/benchmark_nfr05.py

Measures against frozen targets in implementation_plan.md:
- Cold-start all-MiniLM-L6-v2 load (cached weights): < 5.0 s
- Batch ingestion + chunking + ChromaDB indexing (100 notes): < 15.0 s
- Warm semantic search (top-10 across 100 notes): < 50 ms
- Keyword FTS5 search (top-10 across 100 notes): < 20 ms
"""

from __future__ import annotations

import asyncio
import json
import statistics
import sys
import tempfile
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from adapters.embed.sentence_transformer_adapter import SentenceTransformerEmbedAdapter  # noqa: E402
from adapters.vector.chroma_adapter import ChromaVectorStore  # noqa: E402
from application.connection_service import ConnectionService  # noqa: E402
from application.graph_service import GraphService  # noqa: E402
from application.search_service import SearchService  # noqa: E402
from application.vault_service import VaultService  # noqa: E402
from config.settings import Settings  # noqa: E402
from infra.database import Database  # noqa: E402

TOPICS = [
    (
        "databases",
        "SQLite WAL Mode & FTS5",
        "Write-ahead logging enables concurrent readers alongside writers in SQLite. "
        "FTS5 tokenizes text with Porter stemming for fast BM25 keyword retrieval.",
    ),
    (
        "vectors",
        "ChromaDB Versioned Indexing",
        "Tagging each chunk with a SHA-256 content hash prevents stale search results "
        "during note edits. New embeddings are verified before switching SQLite active hash.",
    ),
    (
        "rag",
        "Grounded Retrieval-Augmented Generation",
        "Strict similarity refusal gates prevent language models from fabricating answers "
        "when vault notes lack supporting passages. Inline citations anchor every claim.",
    ),
    (
        "sleep",
        "Circadian Rhythm & Sleep Architecture",
        "Morning light exposure anchors the suprachiasmatic nucleus, improving evening "
        "melatonin onset, deep slow-wave recovery, and memory consolidation during REM.",
    ),
    (
        "rust",
        "Rust Ownership & Borrow Checker",
        "Compile-time lifetime analysis prevents data races and dangling pointers without "
        "requiring a tracing garbage collector or runtime pause overhead.",
    ),
    (
        "distributed",
        "Raft Consensus & Log Replication",
        "Leader election with randomized timeouts and majority quorum appends ensure "
        "linearizable state machine replication across fault-tolerant cluster nodes.",
    ),
    (
        "pkm",
        "Zettelkasten & Evergreen Notes",
        "Atomic concept notes connected through bidirectional wikilinks and semantic "
        "clustering surface unexpected bridges across books, lectures, and engineering logs.",
    ),
    (
        "mlops",
        "Local Embeddings & Privacy Architecture",
        "Running compact 384-dimensional sentence-transformer models locally guarantees "
        "semantic search, clustering, and graph discovery operate offline with low latency.",
    ),
    (
        "frontend",
        "Next.js Static Export & FastAPI Serving",
        "Exporting static pages with Suspense query boundaries lets a single FastAPI server "
        "host both REST APIs and UI routes cleanly on one localhost port.",
    ),
    (
        "security",
        "Localhost Origin & CSRF Defense",
        "Validating Host headers, strict CORS allowlists, custom request headers, and "
        "reparse-point checks protects local developer tools from DNS rebinding and traversal.",
    ),
]

BENCHMARK_QUERIES = [
    "how to prevent stale reads during vector database reindexing",
    "preventing hallucinations when personal notes lack evidence",
    "morning sunlight effects on melatonin and memory consolidation",
    "memory safety without garbage collection pauses",
    "quorum leader election in distributed consensus",
    "discovering hidden links between atomic evergreen notes",
    "offline 384-dimensional semantic embeddings for privacy",
    "hosting exported web interface and python api on one port",
    "defending local tools against DNS rebinding and path traversal",
    "concurrent reads and stemmed keyword ranking in embedded SQL",
]


def _generate_100_notes() -> list[tuple[str, bytes]]:
    files: list[tuple[str, bytes]] = []
    for idx in range(100):
        tag, base_title, body = TOPICS[idx % len(TOPICS)]
        prev_idx = (idx - 1) % 100
        _, prev_title, _ = TOPICS[prev_idx % len(TOPICS)]
        title = f"{base_title} Note {idx + 1:03d}"
        md = (
            f"---\n"
            f"title: \"{title}\"\n"
            f"tags: [{tag}, benchmark, batch-{(idx // 10) + 1}]\n"
            f"---\n\n"
            f"# {title}\n\n"
            f"## Core Concept\n"
            f"{body}\n\n"
            f"## Practical Observation #{idx + 1}\n"
            f"In study note {idx + 1}, we examine how {tag} principles scale across "
            f"personal knowledge vaults and connect with [[{prev_title} Note {prev_idx + 1:03d}]]. "
            f"Clear provenance, deterministic hashing, and fast local indexing keep daily "
            f"research responsive across hundreds of linked Markdown files.\n"
        )
        files.append((f"{tag}/note-{idx + 1:03d}.md", md.encode("utf-8")))
    return files


async def run_benchmark() -> dict[str, object]:
    with tempfile.TemporaryDirectory(
        prefix="second_brain_nfr05_",
        ignore_cleanup_errors=True,
    ) as tmp_dir:
        root = Path(tmp_dir)
        settings = Settings(
            environment="test",
            data_dir=root / "data",
            vault_dir=root / "data" / "vault",
            chroma_dir=root / "data" / "chroma",
            sqlite_path=root / "data" / "second_brain.db",
            runtime_settings_path=root / "data" / "settings.json",
        )
        db = Database(settings.sqlite_path)
        await db.initialize()

        # 1. Separate PyTorch/sentence-transformers import from cached weight load
        t_imp = time.perf_counter()
        import sentence_transformers  # noqa: F401

        library_import_s = round(time.perf_counter() - t_imp, 3)

        t0 = time.perf_counter()
        embedder = SentenceTransformerEmbedAdapter(model_name=settings.embedding_model_name)
        await embedder.warmup()
        cold_load_s = round(time.perf_counter() - t0, 3)

        vector_store = ChromaVectorStore(chroma_dir=settings.chroma_dir)
        vault_service = VaultService(
            settings=settings,
            db=db,
            embedder=embedder,
            vector_store=vector_store,
        )
        search_service = SearchService(db=db, embedder=embedder, vector_store=vector_store)
        graph_service = GraphService(settings=settings, db=db, vector_store=vector_store)

        # 2. Batch ingestion + chunking + ChromaDB indexing (100 Markdown notes)
        notes_payload = _generate_100_notes()
        t_ingest = time.perf_counter()
        ingest_res = await vault_service.ingest_uploaded_files(notes_payload, prefix_folder="bench")
        ingest_100_s = round(time.perf_counter() - t_ingest, 3)

        # Warm up one search before timing loop
        await search_service.semantic_search("warm up query", top_k=10)
        await search_service.keyword_search("warm up query", top_k=10)

        # 3 & 4. Warm semantic search & FTS5 keyword search (20 queries = 2x10)
        sem_times_ms: list[float] = []
        kw_times_ms: list[float] = []
        for q in BENCHMARK_QUERIES * 2:
            sem_res = await search_service.semantic_search(q, top_k=10)
            sem_times_ms.append(sem_res.latency_ms)
            kw_res = await search_service.keyword_search(q, top_k=10)
            kw_times_ms.append(kw_res.latency_ms)

        # Bonus: Knowledge Graph & Pairwise Connections latency on 100 notes
        t_graph = time.perf_counter()
        graph_data = await graph_service.build_graph(semantic_threshold=0.55)
        graph_ms = round((time.perf_counter() - t_graph) * 1000, 2)

        conn_service = ConnectionService(
            settings=settings,
            db=db,
            vector_store=vector_store,
            llm_gateway=None,  # type: ignore[arg-type]
        )
        t_conn = time.perf_counter()
        conn_data = await conn_service.discover_connections(threshold=0.55, recompute=True)
        conn_ms = round((time.perf_counter() - t_conn) * 1000, 2)

        stats = await vault_service.get_stats()

        sem_mean = round(statistics.mean(sem_times_ms), 2)
        sem_p95 = round(sorted(sem_times_ms)[int(len(sem_times_ms) * 0.95) - 1], 2)
        kw_mean = round(statistics.mean(kw_times_ms), 2)
        kw_p95 = round(sorted(kw_times_ms)[int(len(kw_times_ms) * 0.95) - 1], 2)

        report = {
            "notes_indexed": ingest_res["imported_count"],
            "total_chunks": stats["total_chunks"],
            "embedding_model": stats["embedding_model"],
            "embedding_dimensions": stats["embedding_dimensions"],
            "library_import_s": library_import_s,
            "cold_start_embedder_load_s": cold_load_s,
            "cold_start_target_s": 5.0,
            "cold_start_pass": cold_load_s < 5.0,
            "ingest_100_notes_s": ingest_100_s,
            "ingest_100_target_s": 15.0,
            "ingest_100_pass": ingest_100_s < 15.0,
            "semantic_search_mean_ms": sem_mean,
            "semantic_search_p95_ms": sem_p95,
            "semantic_search_target_ms": 50.0,
            "semantic_search_pass": sem_mean < 50.0,
            "keyword_fts5_mean_ms": kw_mean,
            "keyword_fts5_p95_ms": kw_p95,
            "keyword_fts5_target_ms": 20.0,
            "keyword_fts5_pass": kw_mean < 20.0,
            "graph_100_notes_ms": graph_ms,
            "graph_edges": graph_data["stats"]["edge_count"],
            "connections_100_notes_ms": conn_ms,
            "connections_found": conn_data["total"],
        }
        return report


def main() -> None:
    report = asyncio.run(run_benchmark())
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
