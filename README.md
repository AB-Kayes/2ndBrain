# AI Second Brain

Local-first AI Personal Knowledge Management (PKM) platform built in a **unified single-root repository** combining **Next.js `15.5.29` (React `18.3.1`, Tailwind CSS v4)** and **FastAPI (Python `3.12`)**, backed by **SQLite WAL + FTS5**, **ChromaDB** (versioned cosine collections), **local `sentence-transformers/all-MiniLM-L6-v2`** embeddings (384-d), and a **backend privacy-enforced Resilient LLM Gateway** (Groq, Gemini Developer API, and 100% local Ollama).

---

## Architecture & Key Capabilities

| Area | Implemented Features |
| :--- | :--- |
| **Vault & Safe Sync (`FR-01`–`FR-05`, `NFR-03`)** | Upload `.md`/`.txt`/text-selectable `.pdf` files or folders (`webkitdirectory`), paste/write Markdown with live Read/Split/Edit (`Ctrl+S`), and run non-destructive **3-hash Obsidian sync** (`source_hash`, `last_imported_hash`, `managed_hash`) with conflict preview/resolution, `ALLOWED_OBSIDIAN_ROOTS`, and Windows NTFS junction/symlink rejection. Original Obsidian vaults are never modified. |
| **Versioned Zero-Downtime Indexing** | Chunks are keyed by `{note_id}::{content_hash}::chunk_{idx}` and verified in ChromaDB before SQLite's active `indexed_hash` advances. Search, RAG, Connections, Insights, and Graph strictly filter on `chunk.content_hash == note.indexed_hash`. Startup & manual reconciliation recovers orphans and purges stale vectors. |
| **Search Comparison (`FR-06`)** | Built directly into the `/` Workspace left pane (`Files | Search` toggle) with a 1-click **Side-by-Side Compare (FTS5)** canvas comparing ChromaDB semantic search vs. SQLite FTS5 BM25 keyword search with overlap counts, latency comparison, DOMPurify-sanitized `<mark>` highlights, and chunk highlighting (`/?note=<id>&chunk=<idx>`, `FR-13`). |
| **Privacy-Enforced Grounded RAG (`FR-07`–`FR-09`, `NFR-02`, `NFR-04`)** | Dedicated `/ask` streaming & JSON Q&A studio (with optional `?note=<id>` single-note scoping from the Workspace toolbar), clickable `[1]` inline citations, strict `min_rag_similarity` refusal gate (zero LLM call when evidence is absent), pre-first-token streaming fallback boundary (`StreamInterruptedError` on mid-stream disconnect), and fail-closed `privacy_mode="local_only"` (Ollama-only; blocks cloud fallback with HTTP `503`). |
| **Knowledge Discovery (`FR-10`–`FR-12`)** | Contextual Related Notes with inline **Explain** right inside the `/` Workspace inspector, unified `/discover` hub (`Connections | Insights` tabs) with hash-cached bridge explanations, 1–5 ratings, zero-LLM agglomerative topic clusters + cited cross-note insights, and a dedicated `/graph` interactive HiDPI 2D Canvas Knowledge Graph with a monochrome minimap and snappy cursor-anchored zoom. |
| **Controlled Section 5 Evaluation Lab** | Pre-locked 15–20 benchmark questions (`ground_truth_locked_at`), deduplicated Semantic vs. FTS5 `Hit@5`/`Hit@10`/`Recall@K`/`MRR`, human-authoritative claim grading (`supported`/`unsupported`/`uncited`/`unverifiable`), stratified connection rating queue, randomized crossover (`manual_first`/`ai_first`) paired stopwatch, `recharts` dashboards, and JSON export. |
| **Security & Secret Isolation (`NFR-06`)** | Localhost `Host` & `Origin` allowlisting, `X-SecondBrain-Request: 1` CSRF guard on `/api/*` mutations, recursive structlog secret redaction, and atomic write-only `.env` secret updates with user-only ACLs (`GET /api/v1/settings` returns booleans only). |

---

## Prerequisites

- **Node.js `22.12.0`** (pinned in `.nvmrc`, satisfies npm 11 `^20.17.0 || >=22.9.0`)
- **Python `3.12`** managed via `uv` (`uv venv --python 3.12`)
- Optional local private inference: **Ollama** (`ollama pull llama3.1:8b`)
- Optional cloud LLM keys in `.env` (or added via the Settings UI): `GROQ_API_KEY` and/or `GEMINI_API_KEY`

---

## Running the Application

### 1. Development Mode (Hot Reload — Next.js `:3000` + FastAPI `:8001`)
```powershell
uv venv --python 3.12
uv sync
npm install
npm run dev
```
Open `http://localhost:3000` (all `/api/v1/*` and `/health` requests proxy transparently to `127.0.0.1:8001`).

### 2. Single-Port Production / Demo Mode (`http://127.0.0.1:8001`, Zero Node Server)
```powershell
npm run build:single
npm run start:single
```
Open `http://127.0.0.1:8001` — FastAPI serves the static Next.js export (`out/`), `/_next/*` assets, and every `/api/v1/*` endpoint on a single localhost port.

---

## Verified `NFR-05` Performance Benchmarks (100 Notes / 300 Chunks)

Measured locally on Windows with real `sentence-transformers/all-MiniLM-L6-v2` (384-d), ChromaDB cosine HNSW, and SQLite WAL + FTS5 via `uv run python tests/benchmark_nfr05.py`:

| Metric | Target (`NFR-05`) | Measured | Status |
| :--- | :--- | :--- | :--- |
| Cached `all-MiniLM-L6-v2` weight load *(excl. one-time PyTorch import)* | `< 5.0 s` | **`0.461 s`** *(+ 11.30 s one-time PyTorch import at boot)* | **PASS** |
| Batch ingest + chunk + ChromaDB + FTS5 index (100 notes / 300 chunks) | `< 15.0 s` | **`14.665 s`** | **PASS** |
| Warm semantic search (top-10 across 100 notes, 20-query mean / p95) | `< 50 ms` | **`23.74 ms`** (p95 **`24.87 ms`**) | **PASS** |
| Keyword FTS5 BM25 search (top-10 across 100 notes, 20-query mean / p95) | `< 20 ms` | **`6.53 ms`** (p95 **`7.09 ms`**) | **PASS** |
| 2D Knowledge Graph build (100 nodes, 384 edges) | — | **`32.42 ms`** | Fast |
| Pairwise Connection Discovery (100 notes, 750 pairs) | — | **`474.8 ms`** | Fast |

---

## Frontend Route Architecture (5 Focused Pages + Global Settings Modal)

| Route / Trigger | Role |
| :--- | :--- |
| **`/`** (`G W`) | **Workspace** — 3-pane Obsidian-style vault (`Files | Search` left pane + 1-click Side-by-Side Semantic vs. FTS5 Compare, Read/Split/Edit Markdown canvas with **Ask AI** note-scoping button, and collapsible Right Inspector with Contextual Related Notes + inline Explain, Backlinks, Outgoing Links, and Indexed Chunks). |
| **`/ask`** (`G A`) | **Ask AI** — Full-page streaming RAG studio with clickable `[1]` citations, Evidence & History pane, and optional `?note=<id>` single-note scoping. |
| **`/discover`** (`G D`) | **Discover Hub** — Unified `Connections` (`FR-10`/`FR-11`) and `Insights` (`FR-12`) tabs (`?tab=connections|insights`). |
| **`/graph`** (`G G`) | **Graph View** — Dedicated full-bleed 2D Canvas force graph with monochrome interactive minimap and cursor-anchored zoom. |
| **`/evaluation`** (`G E`) | **Evaluation Lab** — Tucked in the sidebar utility bar; 4 streamlined Section 5 tabs (`Retrieval & Queries`, `Groundedness`, `Connections`, `Time Saved`). |
| **`⌘,`** / Sidebar Gear | **Settings Modal** — Global dialog with Privacy Mode, Provider/Models + Test Active LLM, Write-Only `.env` Secrets, and a collapsed **Advanced & Maintenance** section. |

---

## Section 6 Capstone Live Demo Script (`http://127.0.0.1:8001`)

1. **Launch Single-Port Mode:** Run `npm run build:single && npm run start:single` and open `http://127.0.0.1:8001`. You land directly in the 3-pane **Workspace** (`/`) with the bottom Obsidian-style status bar (`Engine ready`, note/chunk count, `all-MiniLM-L6-v2`, privacy mode).
2. **Import / Sync Vault (`FR-01`–`FR-05`):** Click **Import** in the left pane to upload an Obsidian folder (`webkitdirectory`) or preview & apply a safe 3-hash sync from an allowlisted local Obsidian folder (`ALLOWED_OBSIDIAN_ROOTS`). Edit a Markdown note, press `Ctrl+S` to watch versioned zero-downtime re-indexing, and inspect Contextual Related Notes (click **Explain** inline), Backlinks, and Indexed Chunks in the right inspector.
3. **Semantic vs. Keyword Search (`FR-06`):** Switch the left pane toggle to **Search** (or open `⌘K` → *Compare Search*). Enter a conceptual/paraphrase query and click **Side-by-Side Compare (FTS5)** to inspect **Semantic Only** discoveries vs. FTS5 misses, latency badges, and click **Open chunk** to jump directly to the highlighted passage (`/?note=...&chunk=...`).
4. **Grounded Streaming RAG & Refusal (`FR-07`–`FR-09`, `NFR-04`):** Click **Ask AI** from the note toolbar (for single-note scoped Q&A) or navigate to `/ask` (`G A`) for whole-vault Q&A:
   - Ask an in-vault question: watch SSE token streaming, click an inline `[1]` badge to inspect the evidence card, note the actual `provider_used · model_used` badge, and click **Open source chunk** (`FR-13`).
   - Ask an out-of-vault question (e.g., *"How do I bake French croissants?"*): demonstrate the deterministic **Refused (Low Evidence)** `Grounding Gate (No LLM)` response.
5. **Privacy Enforcement & Write-Only Secrets:** Press **`⌘,`** (or click **Settings** / the Privacy pill) from any page to open the Settings Modal. Show that `GET /api/v1/settings` displays only boolean `Configured in .env` flags (never raw keys), expand **Advanced & Maintenance** to inspect Gemini 3.x (`No Temp (3.x)`) vs. Groq capability rows, toggle **Local Only (Ollama Fail-Closed)**, and run **Test Active LLM**.
6. **Knowledge Discovery (`FR-10`–`FR-12`):**
   - `/discover` (`G D`): Review **Connections** (filter to **Hidden links only**, click **Explain Connection**, rate 1–5 stars) and switch to the **Insights** tab to preview zero-LLM agglomerative clusters and synthesize cited cross-note summaries.
   - `/graph` (`G G`): Toggle `[[Wikilinks]]` vs. **AI Semantic** dashed edges, pan/zoom via the monochrome minimap or mouse wheel, hover for neighborhood focus, and click a node to open the Graph Inspector.
7. **Section 5 Evaluation Lab (`/evaluation`, `G E`):** Open from the sidebar footer utility bar. Show pre-locked benchmark queries, run **Run Benchmark** to render the Semantic vs. FTS5 `recharts` `Hit@5`/`Hit@10`/`Recall`/`MRR` chart, grade atomic RAG claims, review stratified connection ratings, run a randomized paired stopwatch trial, and click **Export JSON Report**.

---

## Verification Commands

```powershell
npm run test:backend      # 41 automated pytest tests (security, crash consistency, sync, RAG, discovery, eval, static export)
npm run lint:backend      # uv run ruff check .
npm run typecheck         # tsc --noEmit
npm run lint              # eslint
npm run build             # Next.js production build
npm run build:single      # Next.js static export into out/
uv run python tests/benchmark_nfr05.py
```

---

## Unified Root Rules & Post-Capstone Upgrade Path

- **Next.js App Router** lives strictly under `src/app/` (never create a root `app/` directory).
- **Tailwind CSS v4** (`src/app/globals.css`) scopes scanning via `@import "tailwindcss" source("../");`.
- **Port Standard:** `BACKEND_HOST=127.0.0.1`, `BACKEND_PORT=8001`, `FRONTEND_PORT=3000`.
- **Next.js `15.5.29` → Next.js `16` + React `19` Upgrade Checklist:**
  1. Upgrade `react` & `react-dom` to `^19`, `next` & `eslint-config-next` to `^16`, and `@types/react` / `@types/react-dom` to `^19`.
  2. Verify Radix UI, `cmdk`, and `recharts` peer versions support React 19 cleanly without `forwardRef` deprecations.
  3. Update `eslint.config.mjs` to Next 16's native flat config export (replacing `FlatCompat`).
