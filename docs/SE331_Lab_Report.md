# SE331 Lab Report — AI Second Brain

> **[USE DESIGNATED LAB REPORT COVER PAGE]**  
> **Course:** SE331 — Software Engineering Lab / Capstone  
> **Project Name:** AI Second Brain  
> **Author:** Kayes (Group / Individual details on Cover Page)  
> **Date:** December 2026  

---

## Table of Contents

> *In Microsoft Word, right-click this area and select **Update Field** if an automatic table of contents has been inserted. Alternatively, use **References → Table of Contents** to generate it from the heading styles.*

1. Abstract
2. 1. Introduction
   - 1.1 Background
   - 1.2 Problem Statement
   - 1.3 Project Objectives
   - 1.4 Scope and Limitations
   - 1.5 Intended Users and Stakeholders
3. 2. Requirements Analysis
   - 2.1 Functional Requirements
   - 2.2 Non-Functional Requirements
   - 2.3 Constraints, Assumptions, and Dependencies
4. 3. Software Requirements Specification (SRS)
   - 3.1 Product Perspective
   - 3.2 Product Functions
   - 3.3 User Classes and Characteristics
   - 3.4 External Interface Requirements
   - 3.5 Data Requirements and Business Rules
   - 3.6 Use Cases
   - 3.7 Acceptance Criteria
5. 4. System Design
   - 4.1 Design Overview and Architecture
   - 4.2 Database Design – Entity Relationship Diagram (ERD)
   - 4.3 Data Flow Diagram (DFD)
   - 4.4 User Interface and User Experience (UI/UX) Design
   - 4.5 API and Module Design
   - 4.6 Security and Privacy Design
6. 5. Implementation
   - 5.1 Technology Stack and Development Environment
   - 5.2 Project Structure and Module Breakdown
   - 5.3 Algorithms and Pseudocode
   - 5.4 Key Implementation Details
   - 5.5 Deployment and Configuration
   - 5.6 Testing and Verification
7. 6. Results and Discussion
   - 6.1 Implemented Features and Results
   - 6.2 Evaluation Against Requirements
   - 6.3 Discussion
   - 6.4 Challenges and Mitigations
   - 6.5 Limitations and Future Improvements
8. 7. Student Contributions and Team Collaboration
   - 7.1 Individual Contribution Matrix
9. 8. Conclusion

### List of Figures and Tables

- **Figure 1:** AI Second Brain Hexagonal System Architecture (Section 4.1)
- **Figure 2:** SQLite & Vector Store Entity Relationship Diagram (Section 4.2)
- **Figure 3:** System Data Flow Diagram — Ingestion, Hybrid Search, and Grounded RAG (Section 4.3)
- **Table 1:** Intended Users and Stakeholders (Section 1.5)
- **Table 2:** Functional Requirements (`FR-01` – `FR-13`) (Section 2.1)
- **Table 3:** Non-Functional Requirements (`NFR-01` – `NFR-06`) (Section 2.2)
- **Table 4:** Constraints, Assumptions, and Dependencies (Section 2.3)
- **Table 5:** User Classes and Characteristics (Section 3.3)
- **Table 6:** System Use Cases (`UC-01` – `UC-05`) (Section 3.6)
- **Table 7:** Core REST & SSE API Endpoints (Section 4.5)
- **Table 8:** Technology Stack and Development Environment (Section 5.1)
- **Table 9:** Test Cases and Verification Summary (`TC-01` – `TC-10`) (Section 5.6)
- **Table 10:** Verified `NFR-05` Performance Benchmarks (100 Notes / 300 Chunks) (Section 6.1)
- **Table 11:** Requirements Traceability & Evaluation Matrix (Section 6.2)
- **Table 12:** Challenges and Mitigations (Section 6.4)
- **Table 13:** Individual Contribution Matrix (Section 7.1)

---

## Abstract

Digital note-taking tools such as Obsidian, Notion, and Google Docs make it effortless to capture class notes, research summaries, and project ideas, yet retrieving and connecting knowledge becomes increasingly difficult as a personal archive grows. Traditional keyword search fails when users forget exact terminology, while unlinked notes hide valuable conceptual relationships across topics. **AI Second Brain** is a local-first, privacy-enforced Personal Knowledge Management (PKM) web application designed to help students and knowledge workers search, connect, and reason over their personal notes.

Built in a unified single-root architecture combining **Next.js 15.5 (React 18, TypeScript, Tailwind CSS v4)** and **FastAPI (Python 3.12)**, the system stores structured metadata and Full-Text Search (**SQLite WAL + FTS5 BM25**) locally alongside **ChromaDB** cosine vector collections powered by local **`sentence-transformers/all-MiniLM-L6-v2`** (384-dimensional) embeddings. Core features include non-destructive 3-hash Obsidian vault synchronization, zero-downtime versioned indexing, side-by-side meaning-based vs. exact-match search comparison, hybrid RAG question answering with inline clickable `[N]` source citations and deterministic out-of-vault refusal, hidden note connection discovery with on-demand explanations, automatic topic clustering and cross-note summaries, an interactive 2D Knowledge Map, and a controlled Section 5 Evaluation Lab. Automated verification across **42 pytest test cases** and **100-note `NFR-05` benchmarks** confirmed `23.74 ms` mean semantic search, `6.53 ms` mean FTS5 search, `14.665 s` 100-note ingestion, and strict local-only privacy enforcement.

---

## 1. Introduction

### 1.1 Background

Students, researchers, and software engineers accumulate hundreds of Markdown notes, PDFs, and text snippets across courses, projects, and readings. While modern note-taking platforms excel at capturing and organizing files into folders or manual `[[wikilinks]]`, they remain largely passive repositories. As a personal vault grows beyond a few dozen documents, finding an old insight when the exact wording is forgotten—or noticing how two notes written months apart reinforce one another—requires substantial manual effort. Advances in dense sentence embeddings, vector databases, and Retrieval-Augmented Generation (RAG) enable personal knowledge tools to understand semantic meaning, synthesize cross-note answers with verifiable citations, and surface latent connections while keeping user files under local control.

### 1.2 Problem Statement

Students and knowledge workers with growing digital note collections face five recurring problems:

1. **Vocabulary Mismatch in Search:** Traditional keyword search misses relevant notes when a query uses synonyms or conceptual descriptions rather than the exact words written in the note.
2. **Forgotten Context:** Users remember learning a concept but cannot recall which file or folder contains it.
3. **Missed Cross-Note Connections:** Manually maintaining `[[wikilinks]]` does not scale, leaving related ideas isolated across separate notes.
4. **Slow Cross-Note Synthesis:** Reviewing multiple notes to summarize a common theme or answer a multi-document question is time-consuming.
5. **Hallucination & Privacy Risks in Generic AI Chatbots:** Uploading personal notes to generic AI chats risks exposing private data and produces unverified answers without traceable source citations.

### 1.3 Project Objectives

- **Overall Objective:** Build a local-first, privacy-enforced AI Personal Knowledge Management system that enables users to import, search, connect, and ask cited questions across their personal notes.
- **Specific Objectives:**
  1. **Ingest & Index Safely:** Support Markdown (`.md`), plain text (`.txt`), and selectable `.pdf` files plus non-destructive 3-hash Obsidian vault synchronization, achieving `< 15.0 s` batch indexing for 100 notes (~300 chunks).
  2. **Compare & Retrieve Accurately:** Deliver warm semantic search (`< 50 ms`) alongside SQLite FTS5 exact keyword search (`< 20 ms`), and provide hybrid semantic + FTS5 retrieval in RAG so proper nouns and identifiers are never falsely missed.
  3. **Generate Strictly Grounded Answers:** Produce streaming RAG answers with clickable `[N]` source citations and deterministically refuse out-of-vault queries below the similarity threshold without invoking an LLM.
  4. **Discover Connections & Insights:** Surface hidden semantic note pairs with cached AI explanations, group notes into local topic clusters, synthesize cross-note summaries, and render an interactive 2D Knowledge Map.
  5. **Evaluate Empirically:** Provide a built-in Evaluation Lab measuring retrieval effectiveness (`Hit@5`, `Hit@10`, `Recall@K`, `MRR`), human-verified claim groundedness, connection relevance ratings (`1–5`), and paired time-saved trials.

### 1.4 Scope and Limitations

**In Scope:**
- Importing `.md`, `.txt`, and text-selectable `.pdf` files/folders, creating/editing Markdown notes (`Ctrl+S`), and read-only 3-hash Obsidian vault synchronization.
- Local heading-aware chunking, local `all-MiniLM-L6-v2` embeddings, ChromaDB vector storage, and SQLite WAL + FTS5 indexing.
- Side-by-side AI meaning vs. exact word search comparison, streaming grounded RAG chat with single-note scoping and Q&A history, related-note discovery, topic clustering/summaries, 2D Knowledge Map with minimap, and Section 5 Evaluation Lab.
- Backend-enforced privacy modes (`Private (Offline Only)` via Ollama vs. `Cloud AI Allowed` via Groq/Gemini) and single-port static production serving (`127.0.0.1:8001`).

**Out of Scope / Known Limitations:**
- Real-time multi-user collaboration, authentication/multi-user accounts, and mobile native apps.
- OCR for scanned image-only PDFs (the parser flags non-selectable PDFs with a warning rather than running OCR).
- Live two-way write-back to external Notion, Google Docs, or external Obsidian folders (external vaults are treated strictly read-only to protect user data).
- Fine-tuning custom embedding models or LLMs.

### 1.5 Intended Users and Stakeholders

| User / Stakeholder | Role or Need | Expected Interaction |
| :--- | :--- | :--- |
| **Primary User (Student / Knowledge Worker)** | Needs to quickly locate notes by meaning, ask cited questions, and discover hidden topic links across personal study or project files. | Imports notes or syncs an Obsidian folder, reads/edits notes in `/`, chats with sources in `/ask`, and explores connections in `/graph`. |
| **Course Instructor / Capstone Evaluator** | Assesses software engineering rigor, requirements traceability, security/privacy design, and empirical evaluation results. | Reviews system documentation, runs the live single-port demo, and inspects Section 5 metrics in `/evaluation`. |
| **Developer / Maintainer** | Extends LLM providers, embedding adapters, or UI views without breaking core business logic. | Swaps ports/adapters (`EmbedGateway`, `VectorStore`, `LLMGateway`) and runs the 42-test automated pytest suite. |

*Table 1: Intended Users and Stakeholders.*

---

## 2. Requirements Analysis

### 2.1 Functional Requirements

| ID | Requirement (The system shall…) | Priority | Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-01** | The system shall allow the user to import Markdown (`.md`), plain text (`.txt`), and text-selectable `.pdf` files/folders, and sync an allowlisted local Obsidian folder without modifying the source. | Must | Uploaded or synced files appear in the Notes explorer with `index_status = indexed` and external files remain unmodified. |
| **FR-02** | The system shall parse imported notes and extract YAML frontmatter, `#tags`, `[[wikilinks]]`, headings, and word counts. | Must | Parsed metadata persists in `notes`, `note_tags`, and `note_wikilinks`; malformed YAML or image-only PDFs surface non-fatal warnings. |
| **FR-03** | The system shall split notes into searchable, heading-aware overlapping chunks with deterministic versioned IDs. | Must | Each chunk records `chunk_index`, `heading_path`, character offsets, optional `page_number`, and ID `{note_id}::{hash}::chunk_{idx}`. |
| **FR-04** | The system shall generate 384-dimensional semantic embeddings for note chunks and note centroids locally using `all-MiniLM-L6-v2`. | Must | Embeddings are produced locally with zero external API calls and `dimensions == 384`. |
| **FR-05** | The system shall store chunk and centroid embeddings in a persistent vector database (ChromaDB) filtered by active `indexed_hash`. | Must | Only chunks matching `note.indexed_hash` appear in search, RAG, connections, insights, and map queries. |
| **FR-06** | The system shall allow meaning-based semantic search and side-by-side comparison against SQLite FTS5 exact keyword search. | Must | Side-by-side compare returns ranked hits, overlap counts, sanitized `<mark>` highlights, and per-engine latency. |
| **FR-07** | The system shall retrieve relevant note chunks for a user question using hybrid semantic + FTS5 keyword matching. | Must | Top-`k` deduplicated chunks matching active `indexed_hash` (and optional tag/note scope) are retrieved. |
| **FR-08** | The system shall generate grounded answers using the retrieved context and the configured LLM (Ollama, Groq, or Gemini) via streaming SSE or JSON. | Must | Answers stream token-by-token and include provider/model provenance; out-of-vault queries below threshold refuse deterministically. |
| **FR-09** | The system shall display inline numeric `[N]` citations and a clickable Sources list for every answer. | Must | Clicking `[N]` highlights and scrolls to the corresponding source card in the Chat Sources pane. |
| **FR-10** | The system shall discover semantically related note pairs and distinguish hidden links from existing `[[wikilinks]]`. | Must | Pairs above threshold are persisted in `note_connections` with similarity scores, strata, and `has_wikilink` flags. |
| **FR-11** | The system shall generate and hash-cache on-demand AI explanations for suggested note connections. | Should | Clicking **Explain** returns a concise bridge explanation cached against `(hash_a, hash_b)` and invalidates on note edits. |
| **FR-12** | The system shall group related notes into topic clusters locally and synthesize cited cross-note topic summaries. | Should | Local agglomerative clustering detects groups at zero LLM cost; **Summarize** produces a persisted cited insight summary. |
| **FR-13** | The system shall allow the user to open the source note and scroll directly to the cited passage behind any AI result. | Must | Clicking **View in note** opens `/?note=<id>&chunk=<idx>`, highlights the matching block, and scrolls it into view. |

*Table 2: Functional Requirements (`FR-01` – `FR-13`).*

### 2.2 Non-Functional Requirements

| ID | Quality Attribute | Requirement / Measurable Target | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-01** | Capacity & Scalability | Support 50–100+ notes (~300+ chunks) smoothly while maintaining interactive UI responsiveness. | 100-note / 300-chunk benchmark script (`tests/benchmark_nfr05.py`) |
| **NFR-02** | Groundedness & Attribution | Every generated in-vault answer must include traceable source citations (`[1]..[N]`) and exact `provider_used` / `model_used` provenance. | Automated RAG unit tests + human claim grading in Evaluation Lab |
| **NFR-03** | Privacy & User Control | User notes, SQLite DB, and vector indices remain on local disk; `Private (Offline Only)` mode must fail closed (`503`) if Ollama is unavailable without calling cloud APIs. | `test_settings_secret_isolation_and_local_only_enforcement` |
| **NFR-04** | Reliability & Refusal | Out-of-vault queries below `min_rag_similarity` must be refused deterministically before calling an LLM; mid-stream failures must halt cleanly without mixing providers. | `test_rag_refuses_out_of_vault_question_without_calling_llm` & SSE boundary tests |
| **NFR-05** | Performance | Cached embedder load `< 5.0 s`; 100-note ingest `< 15.0 s`; warm semantic search `< 50 ms`; FTS5 keyword search `< 20 ms`. | Measured via `uv run python tests/benchmark_nfr05.py` |
| **NFR-06** | Maintainability & Portability | Core business logic follows Hexagonal Architecture (`ports/` + `adapters/`) so embedding, vector, and LLM providers are replaceable without rewriting services; single-port local execution on Windows/macOS/Linux. | Code review, `ruff`, `tsc --noEmit`, and `test_static_export_serving.py` |

*Table 3: Non-Functional Requirements (`NFR-01` – `NFR-06`).*

### 2.3 Constraints, Assumptions, and Dependencies

| Type | Description | Impact / Mitigation |
| :--- | :--- | :--- |
| **Constraint** | Must run locally on a standard laptop CPU (`127.0.0.1:8001` / `:3000`) with zero external database servers. | Uses embedded SQLite WAL + FTS5 and local ChromaDB persistence; caches `all-MiniLM-L6-v2` locally (`~0.46 s` warm load). |
| **Constraint** | External Obsidian vaults must never be modified or exposed to symlink/junction traversal. | Enforces `ALLOWED_OBSIDIAN_ROOTS`, resolves real paths, blocks NTFS junctions/symlinks, and copies into `data/vault/`. |
| **Assumption** | PDFs imported by users contain selectable embedded text rather than scanned images. | Parser detects zero-text PDFs and attaches a clear non-OCR warning instead of failing silently. |
| **Dependency** | Cloud LLM inference (Groq / Gemini) requires valid API keys and internet; offline mode requires local Ollama (`127.0.0.1:11434`). | `ResilientLLMGateway` supports circuit breaking, pre-token fallback, and atomic `.env` key updates via Settings. |

*Table 4: Constraints, Assumptions, and Dependencies.*

---

## 3. Software Requirements Specification (SRS)

### 3.1 Product Perspective

AI Second Brain is a standalone, single-user local-first web application. The Next.js frontend communicates exclusively with the FastAPI backend over localhost REST and Server-Sent Events (SSE) endpoints. In development mode, Next.js (`:3000`) proxies `/api/v1/*` and `/health` to FastAPI (`:8001`). In single-port production/demo mode, FastAPI serves the statically exported Next.js bundle (`out/`) alongside all API routes on `http://127.0.0.1:8001` with no Node.js runtime required.

### 3.2 Product Functions

1. **Notes Workspace (`/`):** Browse, filter, create, upload, sync, read, split-edit (`Ctrl+S`), and delete notes; search by filter, AI meaning, or exact word match; compare AI vs. exact search side by side; inspect related notes, backlinks, outgoing links, tags, and indexed sections.
2. **AI Chat (`/ask`):** Stream grounded answers over the entire vault or a single scoped note (`?note=<id>`), inspect clickable `[N]` sources, jump to exact source passages, and manage persistent Q&A history.
3. **Knowledge Map & Topic Insights (`/graph`):** Visualize explicit note links and AI semantic connections in an interactive 2D force graph with a monochrome minimap, and switch to **Topic Insights** (`?view=insights`) to cluster related notes locally and generate cited topic summaries.
4. **Settings Modal (`⌘,`):** Configure AI Privacy Mode (`Private (Offline Only)` vs. `Cloud AI Allowed`), primary/backup AI providers, API keys, and advanced indexing/threshold controls.
5. **Evaluation Lab (`/evaluation`):** Register and pre-lock benchmark queries, run Semantic vs. FTS5 retrieval comparisons, grade atomic RAG claims, rate stratified connections, record paired manual-vs-AI timing trials, and export JSON reports.

### 3.3 User Classes and Characteristics

| User Class | Technical Experience | Permissions / Responsibilities |
| :--- | :--- | :--- |
| **Everyday PKM User** | Low to Moderate | Creates, imports, searches, reads, and chats with notes; explores Map and Topic Insights; adjusts basic Privacy and AI Settings. |
| **Capstone Evaluator / Power User** | Moderate to High | Configures `.env` keys or local Ollama, runs `Eval Lab` benchmarks, inspects technical hashes, and audits refusal/privacy enforcement. |

*Table 5: User Classes and Characteristics.*

### 3.4 External Interface Requirements

- **User Interface:** Responsive full-bleed desktop workspace (collapsible left navigation rail, collapsible note list, editorial reading/editing canvas, on-demand 2-tab inspector) and mobile bottom navigation; supports Paper Light and Obsidian Dark themes plus `⌘K` Quick Switcher.
- **Hardware Interface:** Standard x86_64/ARM64 laptop or desktop CPU; minimum 4 GB RAM recommended for PyTorch + `all-MiniLM-L6-v2` inference. No specialized GPU or external hardware required.
- **Software Interface:** Windows 10/11, macOS, or Linux; Python 3.12 (`uv`), Node.js 22.12.0 (build/dev), SQLite 3 with FTS5 (`porter unicode61`), ChromaDB (`>= 1.0`), `sentence-transformers`, `pypdf`, Groq SDK, `google-genai` SDK, and optional Ollama REST API (`http://127.0.0.1:11434`).
- **Communication Interface:** HTTP/1.1 & SSE (`text/event-stream`) over localhost (`127.0.0.1:8001` and `localhost:3000`); JSON payloads; mutating requests protected by `Origin` allowlisting and `X-SecondBrain-Request: 1` header.

### 3.5 Data Requirements and Business Rules

1. **Zero-Downtime Versioned Indexing:** Edited notes retain their prior `indexed_hash` until new chunks are embedded, written to ChromaDB, verified, and committed atomically in SQLite; old vector versions are purged only after commit.
2. **Non-Destructive 3-Hash Sync:** External Obsidian files are tracked using `source_hash`, `last_imported_hash`, and `managed_hash` to classify changes (`new`, `update`, `unchanged`, `local_preserved`, `conflict`, `source_missing`) before user confirmation.
3. **Secret Isolation:** API keys (`GROQ_API_KEY`, `GEMINI_API_KEY`) are written atomically to `.env` with restricted user-only permissions and never stored in `data/settings.json` or returned by `GET /api/v1/settings`.
4. **Grounding & Refusal Gate:** If hybrid retrieval finds no chunk or the highest similarity falls below `min_rag_similarity` (without an FTS5 keyword rescue match), the system refuses without calling any LLM.

### 3.6 Use Cases

| Use Case ID / Name | Primary Actor | Preconditions | Main Success Flow | Alternative / Exception Flow | Postconditions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UC-01: Import / Sync Notes** | PKM User | App running; files ready (`.md`, `.pdf`, `.txt`). | 1. Click Import.<br>2. Select files/folder or Obsidian path.<br>3. Confirm import/sync. | Scanned PDF → non-OCR warning attached; Sync conflict → user picks resolution strategy. | Notes saved in `data/vault/`, parsed, chunked, and indexed in SQLite & ChromaDB. |
| **UC-02: Hybrid Search & Compare** | PKM User | At least 1 indexed note. | 1. Type query in Notes search bar.<br>2. Switch to `Meaning` or `Exact` or open Compare.<br>3. Click result. | No matches → empty state suggests rephrasing or trying AI meaning search. | Note opens and scrolls directly to the matched passage. |
| **UC-03: Grounded AI Chat** | PKM User | Indexed notes; active LLM or Ollama ready. | 1. Open Chat (`/ask`) or click Ask AI from a note.<br>2. Submit question.<br>3. Stream answer and click `[N]` source. | Out-of-vault query → Grounding Gate refuses; Offline Ollama down → `503` error with Settings CTA. | Answer with citations displayed and optionally saved in `qa_history`. |
| **UC-04: Explore Map & Topic Insights** | PKM User | 2+ indexed notes. | 1. Open Map (`/graph`).<br>2. Inspect note circle neighbors or switch to `Topic Insights`.<br>3. Click **Summarize**. | Unlinked vault → adjusts Match slider or adds notes. | Topic summary generated with clickable source links. |
| **UC-05: Run Evaluation Benchmark** | Evaluator | Benchmark questions registered. | 1. Open Eval Lab (`/evaluation`).<br>2. Lock questions & run Retrieval benchmark.<br>3. Grade claims & export JSON. | Attempt to edit locked ground truth → backend rejects (`409`/validation error). | Section 5 metrics computed and exported as JSON. |

*Table 6: System Use Cases (`UC-01` – `UC-05`).*

### 3.7 Acceptance Criteria

The project is accepted when:
1. All 13 functional requirements (`FR-01`–`FR-13`) and 6 non-functional requirements (`NFR-01`–`NFR-06`) are demonstrated working in single-port mode (`http://127.0.0.1:8001`).
2. `npm run lint`, `npm run typecheck`, `npm run lint:backend`, and `npm run build:single` complete with zero errors.
3. All **42 automated pytest tests** pass and the 100-note `NFR-05` benchmark satisfies all latency and ingestion thresholds.

---

## 4. System Design

### 4.1 Design Overview and Architecture

AI Second Brain follows a **Hexagonal (Ports & Adapters)** backend architecture paired with a statically exportable **Next.js App Router** frontend:

- **API Layer (`api/`):** FastAPI routers, dependency container (`AppContainer`), global domain exception handlers, and `LocalhostSecurityMiddleware`.
- **Application Layer (`application/`):** Pure orchestration services (`VaultService`, `SearchService`, `RAGService`, `ConnectionService`, `InsightService`, `GraphService`, `EvaluationService`, `DocumentParser`, `RecursiveChunker`).
- **Domain & Ports (`domain/`, `ports/`):** Framework-independent entities (`NoteRecord`, `NoteChunk`, `RAGAnswer`, `VectorChunkHit`) and protocols (`EmbedGateway`, `VectorStore`, `LLMGateway`).
- **Adapters & Infrastructure (`adapters/`, `infra/`, `config/`):** Concrete implementations for `SentenceTransformerEmbedder`, `ChromaVectorStore`, `GroqAdapter`, `GeminiAdapter`, `OllamaAdapter`, `ResilientLLMGateway`, and `Database` (SQLite WAL + FTS5).

```mermaid
flowchart TB
  UI["Next.js 15 Frontend\n(/ Notes · /ask Chat · /graph Map & Insights · /evaluation · ⌘, Settings)"]
  SEC["FastAPI + LocalhostSecurityMiddleware\n(Host/Origin Allowlist · CSRF X-SecondBrain-Request)"]
  APP["Application Services\n(Vault · Search · Hybrid RAG · Connections · Insights · Graph · Eval)"]
  PORTS["Hexagonal Ports\n(EmbedGateway · VectorStore · LLMGateway)"]

  subgraph INFRA["Local Storage & Inference"]
    DB["SQLite WAL + FTS5\n(notes · chunks_meta · qa_history · eval)"]
    VEC["ChromaDB Persistent HNSW\n(chunks · note_centroids)"]
    EMB["Local all-MiniLM-L6-v2\n(384-d embeddings)"]
    OLL["Local Ollama\n(Offline Private Mode)"]
  end

  CLOUD["Cloud LLMs (Optional)\nGroq · Google Gemini"]

  UI -- "REST + SSE (localhost:8001)" --> SEC --> APP
  APP --> DB
  APP --> PORTS
  PORTS --> EMB
  PORTS --> VEC
  PORTS --> OLL
  PORTS -. "cloud_allowed only" .-> CLOUD
```

*Figure 1: AI Second Brain Hexagonal System Architecture.*

### 4.2 Database Design – Entity Relationship Diagram (ERD)

SQLite (`data/second_brain.db`, WAL mode, foreign keys enabled) maintains 11 relational tables plus the `notes_fts` FTS5 virtual table. Every chunk in `note_chunks_meta` and ChromaDB is keyed by `content_hash` and filtered against `notes.indexed_hash`.

```mermaid
erDiagram
  notes ||--o{ note_tags : has
  notes ||--o{ note_wikilinks : links_from
  notes ||--o{ note_chunks_meta : contains
  notes ||--o{ note_connections : note_a
  notes ||--o{ note_connections : note_b
  eval_questions ||--o{ eval_timing_trials : measures
  eval_questions ||--o{ eval_groundedness_reviews : audits

  notes {
    TEXT id PK
    TEXT slug UK
    TEXT title
    TEXT relative_path UK
    TEXT file_type
    TEXT content_hash
    TEXT indexed_hash
    TEXT source_hash
    TEXT last_imported_hash
    TEXT managed_hash
    TEXT index_status
    TEXT sync_status
  }
  note_tags {
    TEXT note_id PK
    TEXT tag PK
  }
  note_wikilinks {
    TEXT source_note_id PK
    TEXT target_title PK
    TEXT resolved_note_id
  }
  note_chunks_meta {
    TEXT chunk_id PK
    TEXT note_id FK
    TEXT content_hash
    INTEGER chunk_index
    TEXT heading_path
    INTEGER page_number
    TEXT text
  }
  qa_history {
    TEXT id PK
    TEXT question
    TEXT answer
    INTEGER grounded
    INTEGER refused
    TEXT provider_used
    TEXT model_used
  }
  note_connections {
    TEXT id PK
    TEXT note_a_id FK
    TEXT note_b_id FK
    REAL similarity
    TEXT stratum
    INTEGER has_wikilink
    TEXT explanation
    INTEGER user_rating
  }
  insights {
    TEXT id PK
    TEXT cluster_label
    TEXT summary_markdown
    REAL cohesion_score
    TEXT provider_used
  }
  eval_questions {
    TEXT id PK
    TEXT question
    TEXT category
    TEXT ground_truth_locked_at
    TEXT assigned_timing_order
  }
  eval_runs {
    TEXT id PK
    TEXT run_type
    INTEGER question_count
    TEXT summary_json
  }
  eval_groundedness_reviews {
    TEXT id PK
    TEXT eval_question_id FK
    REAL groundedness_rate
    INTEGER refused
  }
  eval_timing_trials {
    TEXT id PK
    TEXT eval_question_id FK
    REAL manual_seconds
    REAL ai_seconds
    TEXT order_used
  }
```

*Figure 2: SQLite Entity Relationship Diagram (`infra/database.py`).*

### 4.3 Data Flow Diagram (DFD)

```mermaid
flowchart LR
  U["User"] -- "Upload / Edit / Sync" --> P1["1. Parse & Versioned Index"]
  P1 -- "Chunks + Centroids" --> VDB[("ChromaDB")]
  P1 -- "Metadata + FTS5" --> SQL[("SQLite WAL")]

  U -- "Query / Chat" --> P2["2. Hybrid Retriever\n(Semantic + FTS5 Rescue)"]
  VDB --> P2
  SQL --> P2
  P2 -- "Score < Threshold" --> R["Deterministic Refusal\n(Zero LLM Call)"]
  P2 -- "Top-k Grounded Excerpts" --> P3["3. Resilient LLM Gateway\n(Privacy Enforced)"]
  P3 -- "SSE Tokens + [N] Citations" --> U
  P3 -- "Save History" --> SQL

  VDB -- "Active Centroids" --> P4["4. Map & Topic Insights\n(Connections + Clustering)"]
  P4 -- "2D Graph / Summaries" --> U
```

*Figure 3: System Data Flow Diagram.*

### 4.4 User Interface and User Experience (UI/UX) Design

The frontend adopts a calm, Paper Light / Obsidian Dark PKM aesthetic structured into **4 focused routes + 1 global modal** to avoid route sprawl and technical clutter:

1. **Notes (`/`):** A calm 2-pane default layout (`248px` collapsible left explorer `⌘\` + `740px` editorial reader/editor canvas). A unified search bar supports `Filter`, `Meaning`, `Exact`, and 1-click Side-by-Side Compare. Technical SHA hashes and status badges are tucked into a closed-by-default 2-tab Right Inspector (`Links | Details`, `⌘I`).
2. **Chat (`/ask`):** Full-page streaming Q&A with clickable starter question chips, plain-English depth selector (`Detail: Quick / Balanced / Deep`), optional single-note scoping (`?note=<id>`), clickable `[N]` citations that smoothly scroll the `Sources` panel, and **View in note** deep links that scroll directly to the cited passage.
3. **Map & Topic Insights (`/graph`):** Full-bleed interactive 2D Canvas force graph with a monochrome minimap and cursor-anchored zoom, plus a **`Map | Topic Insights`** toggle (`?view=insights`) for auto-detected Topic Groups and cited Topic Summaries.
4. **Evaluation Lab (`/evaluation`):** Tucked quietly in the sidebar footer utility bar (`G E`), organized into 4 Section 5 tabs (`Retrieval & Queries`, `Groundedness`, `Connections`, `Time Saved`).
5. **Settings Modal (`⌘,`):** Plain-language Privacy toggle (`Private (Offline Only)` vs. `Cloud AI Allowed`), Primary/Backup AI selection, `Test Connection`, API key fields, and a collapsed **Advanced & Maintenance** section.

### 4.5 API and Module Design

| Endpoint Group | Key Endpoints | Request / Response Format | Auth / Error Handling |
| :--- | :--- | :--- | :--- |
| **Health & Stats** | `GET /health`, `GET /api/v1/stats` | JSON health & vault counts | Localhost `Host` check |
| **Notes & Sync** | `GET/POST /api/v1/notes`, `PUT/DELETE /api/v1/notes/{id}`, `POST /ingest/upload`, `POST /ingest/obsidian-path/preview`, `POST /reconcile` | JSON & `multipart/form-data` | `Origin` + `X-SecondBrain-Request: 1` on mutations; `404`/`400`/`409` JSON errors |
| **Search** | `POST /api/v1/search/semantic`, `/keyword`, `/compare` | JSON query, `top_k`, filters → ranked hits & latency | `422` validation error on empty query |
| **Grounded RAG** | `POST /api/v1/rag/ask`, `POST /api/v1/rag/ask/stream`, `GET/DELETE /api/v1/rag/history` | JSON or SSE (`citations`, `token`, `done`, `error`) | `503` on `LocalPrivateModeError`; SSE `event: error` mid-stream |
| **Discovery** | `GET /api/v1/connections`, `POST /connections/{id}/explain`, `POST /connections/{id}/rate`, `GET /insights/clusters`, `POST /insights/generate`, `GET /graph` | JSON pairs, explanations, clusters, nodes/edges | Cached explanations invalidated on note hash change |
| **Settings** | `GET/PUT /api/v1/settings`, `PUT /settings/secrets`, `GET /settings/models`, `POST /settings/test-llm` | JSON (booleans only for secrets; write-only `.env` updates) | `extra="forbid"` rejects unexpected secret fields |
| **Evaluation** | `GET /api/v1/eval/summary`, `POST /questions`, `POST /questions/{id}/lock`, `POST /retrieval/run`, `POST /groundedness/run`, `POST /timing` | JSON benchmarks, claim verdicts, paired trials | Rejects modifications to locked ground truth |

*Table 7: Core REST & SSE API Endpoints.*

### 4.6 Security and Privacy Design

- **Localhost Origin & CSRF Protection:** `LocalhostSecurityMiddleware` validates `Host` (`127.0.0.1` / `localhost`), enforces localhost `Origin` allowlists, blocks unauthorized CORS preflights, and requires `X-SecondBrain-Request: 1` on all mutating `/api/*` requests.
- **Secret Isolation & Log Redaction:** API keys live exclusively in `.env` (updated atomically via `.env.tmp` + `os.replace` and restricted with `icacls` user-only ACLs on Windows). `infra/logging_config.py` recursively redacts keys matching `api_key`, `secret`, `token`, `authorization`, and `password`.
- **Filesystem Path Safety:** Upload relative paths reject `..` traversal; Obsidian sync restricts paths to `ALLOWED_OBSIDIAN_ROOTS` and rejects symlinks and Windows NTFS junctions.
- **Fail-Closed Offline Privacy:** When `privacy_mode = "local_only"`, `ResilientLLMGateway` restricts candidates strictly to local Ollama and raises `LocalPrivateModeError` (HTTP `503`) rather than falling back to cloud providers.
- **XSS Sanitization & Recovery:** Keyword FTS5 `<mark>` snippets are sanitized with `DOMPurify` (`ALLOWED_TAGS: ["mark"]`). Startup and manual reconciliation (`POST /api/v1/notes/reconcile`) recover orphaned vault files and purge stale ChromaDB vectors.

---

## 5. Implementation

### 5.1 Technology Stack and Development Environment

| Layer / Purpose | Technology and Version | Reason for Selection |
| :--- | :--- | :--- |
| **Frontend** | Next.js `15.5.29`, React `18.3.1`, TypeScript `5.8.3`, Tailwind CSS v4, Radix UI, Recharts `2.15.4`, Lucide React | App Router static export (`output: "export"`) allows single-port serving from FastAPI with responsive accessible primitives. |
| **Backend** | Python `3.12.13`, FastAPI `>=0.115.0`, Uvicorn, Pydantic v2, `structlog` | Async request/SSE streaming, strong schema validation, and clean dependency injection. |
| **Database & Vectors** | SQLite 3 (WAL + FTS5 `porter unicode61` via `aiosqlite`), ChromaDB `>=1.0.0` | Embedded zero-config relational metadata, BM25 keyword search, and persistent cosine HNSW vector search. |
| **AI & Parsing** | `sentence-transformers` (`all-MiniLM-L6-v2`), `pypdf`, `groq`, `google-genai`, `httpx` (Ollama), `scikit-learn` | Fast local 384-d embeddings, local agglomerative topic clustering, and multi-provider LLM resilience. |
| **Tools / Deployment** | `uv`, Node.js `22.12.0`, Git, `pytest`, `ruff`, `eslint`, `tsc` | Reproducible Python/Node environments, static analysis, and automated testing. |

*Table 8: Technology Stack and Development Environment.*

### 5.2 Project Structure and Module Breakdown

```text
2ndBrain/
├── api/                  # FastAPI routers, dependency container, security middleware, error handlers
├── application/          # Core services: parser, chunker, vault, search, rag, connection, insight, graph, eval
├── domain/               # Pure domain dataclasses and typed exception hierarchy
├── ports/                # Hexagonal interfaces (EmbedGateway, VectorStore, LLMGateway)
├── adapters/             # Concrete embedder (SentenceTransformer), vector store (ChromaDB), LLMs (Groq/Gemini/Ollama)
├── config/               # Pydantic settings, capability-aware MODEL_REGISTRY, atomic .env secret writer
├── infra/                # SQLite schema/WAL manager & structlog secret-redacting logger
├── src/                  # Next.js App Router frontend (/, /ask, /graph, /evaluation + shared UI components)
├── tests/                # 42 automated pytest suites + 100-note NFR-05 benchmark script
├── main.py               # FastAPI entrypoint + static export (out/) mount & API 404 precedence
└── package.json          # Unified dev, lint, typecheck, single-port build, and test scripts
```

### 5.3 Algorithms and Pseudocode

#### Algorithm 1: Zero-Downtime Versioned Note Indexing (`VaultService`)

- **Purpose:** Update a note's file, SQLite metadata, FTS5 index, and ChromaDB vectors without exposing partial states or losing the working index on failure.
- **Input:** `note_id`, `raw_content`, `title`. **Output:** Committed `NoteDetail` with updated `indexed_hash`.
- **Preconditions:** Validated path within `data/vault/`; embedder and ChromaDB initialized.

```text
BEGIN
  parsed <- parse_document(raw_content, title)
  new_hash <- sha256(raw_content)
  chunks <- chunk_document(note_id, new_hash, parsed)
  IF chunks is empty THEN
    UPDATE notes SET index_status = 'indexed', indexed_hash = new_hash
    RETURN note
  END IF
  embeddings <- embed_texts([c.text for c in chunks] + [mean_centroid])
  upsert_chunks_and_centroid_to_chroma(chunks, embeddings)
  IF NOT verify_chunks_and_centroid_exist(note_id, new_hash) THEN
    delete_note_version(note_id, new_hash)
    RAISE IndexingError("Verification failed; previous index preserved")
  END IF
  BEGIN SQLITE TRANSACTION
    UPDATE notes SET indexed_hash = new_hash, index_status = 'indexed'
    REPLACE note_tags, note_wikilinks, note_chunks_meta, notes_fts
  COMMIT
  delete_old_chroma_versions_except(note_id, new_hash)
  RETURN get_note_detail(note_id)
END
```

- **Time Complexity:** $O(C \cdot E + C \log N)$ where $C$ is chunk count for the note, $E$ is embedding inference cost per chunk, and $N$ is total indexed chunks in HNSW.
- **Space Complexity:** $O(C \cdot d)$ for storing $C$ 384-dimensional embeddings in memory during batch upsert.

#### Algorithm 2: Hybrid Semantic + FTS5 RAG Retrieval with Grounding Gate (`RAGService`)

- **Purpose:** Retrieve active, deduplicated note passages using both vector similarity and exact FTS5 keyword rescue, refusing out-of-vault queries before invoking an LLM.
- **Input:** `question`, `top_k`, optional `tag` / `note_ids`. **Output:** Ranked `CitationItem[]` or deterministic refusal.
- **Preconditions:** Active `indexed_hash` present on indexed notes; `min_rag_similarity` configured.

```text
BEGIN
  q_vec <- embed_texts([question])[0]
  semantic_hits <- chroma.query_chunks(q_vec, top_k = max(24, top_k * 4))
  fts_query <- build_safe_fts_query(question)
  fts_hits <- query_active_chunks_via_fts5(fts_query, tag, note_ids)
  merged <- merge_by_chunk_id_keeping_max_score(semantic_hits, fts_hits)
  selected <- filter_active_indexed_hash_and_deduplicate_per_note(merged, top_k)
  IF selected is empty OR max(hit.score for hit in selected) < min_rag_similarity THEN
    RETURN Refusal("Insufficient evidence in vault", provider="none", model="grounding_gate")
  END IF
  RETURN stream_or_complete_grounded_llm(question, selected)
END
```

- **Time Complexity:** $O(\log N + K \log K)$ where $N$ is total indexed chunks and $K$ is candidate pool size (`max(24, 4 * top_k)`).
- **Space Complexity:** $O(K)$ for merging and deduplicating candidate chunks.

#### Algorithm 3: Agglomerative Topic Clustering (`InsightService`)

- **Purpose:** Group notes into topical clusters locally at zero LLM cost using pairwise cosine distances of note centroids.
- **Input:** Active note centroids, `distance_threshold`. **Output:** Ranked `ClusterPreview[]` with cohesion scores.
- **Preconditions:** At least 2 indexed notes with active centroids in ChromaDB.

```text
BEGIN
  centroids <- fetch_active_note_centroids()
  IF len(centroids) < 2 THEN RETURN [] END IF
  dist_matrix <- 1.0 - cosine_similarity_matrix(centroids)
  labels <- AgglomerativeClustering(metric='precomputed', linkage='average',
                                    distance_threshold=distance_threshold).fit_predict(dist_matrix)
  clusters <- group_notes_with_count_ge_2(labels)
  FOR each cluster IN clusters DO
    cluster.cohesion_score <- mean_pairwise_cosine_similarity(cluster.notes)
  END FOR
  RETURN sort_descending_by_cohesion_and_size(clusters)[:max_clusters]
END
```

- **Time Complexity:** $O(M^2 \log M)$ for $M$ active notes.
- **Space Complexity:** $O(M^2)$ for the pairwise cosine distance matrix.

### 5.4 Key Implementation Details

- **Capability-Aware Model Registry (`config/registry.py`):** Explicitly declares model capabilities (`supports_temperature`, `supports_reasoning_effort`, `max_output_tokens`) so adapters omit legacy sampling parameters on Gemini 3.x models and allocate sufficient token budgets (`256` tokens on `/test-llm`, `2048` tokens in RAG) for reasoning models such as `openai/gpt-oss-20b`.
- **Pre-First-Token Streaming Fallback Boundary (`adapters/llm/resilient_gateway.py`):** Failures before the first emitted token transparently retry or fall back to the next provider; failures after the first token raise `StreamInterruptedError` immediately so partial answers from two different models are never stitched together.
- **Windows ChromaDB Concurrency Guard (`adapters/vector/chroma_adapter.py`):** Per-store `threading.Lock()` plus bounded 3-attempt retry guards against transient Rust HNSW `Nothing found on disk` races during rapid concurrent test/index cycles.

### 5.5 Deployment and Configuration

- **Development Mode:** `npm run dev` launches FastAPI (`127.0.0.1:8001 --reload`) and Next.js (`localhost:3000`) concurrently; Next.js rewrites `/api/v1/*` and `/health` to `:8001`.
- **Single-Port Production / Demo Mode:** `npm run build:single && npm run start:single` exports Next.js to `out/` and serves both the static UI and FastAPI API on `http://127.0.0.1:8001` with zero Node.js server.
- **Environment Configuration:** Non-secret defaults (`BACKEND_PORT=8001`, `FRONTEND_PORT=3000`, `PRIVACY_MODE`, `ALLOWED_OBSIDIAN_ROOTS`) reside in `.env` / `data/settings.json`; optional `GROQ_API_KEY` and `GEMINI_API_KEY` are configured in `.env` or via Settings (`⌘,`) without ever being committed to Git.

### 5.6 Testing and Verification

| Test Case ID | Requirement ID | Test Scenario / Steps | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-01** | `FR-01`–`FR-05` | Import/update/delete Markdown & blank PDF; simulate 4 crash windows + `reconcile`. | Versioned hashes commit atomically; blank PDF flags warning; orphans recovered. | All 7 tests in `test_vault_consistency_and_sync.py` & 5 parser tests passed. | **Pass** |
| **TC-02** | `FR-06` | Query conceptual synonym `"sleep"` vs. literal phrase using `SearchService.compare_search`. | Semantic retrieves target note; FTS5 ranks exact matches with `<mark>` snippets. | `test_real_minilm_semantic_vs_fts5_keyword_comparison_and_backlinks` passed. | **Pass** |
| **TC-03** | `FR-07`, `NFR-04` | Ask out-of-vault `"French croissants"` and exact term `"AutoPings"` below semantic threshold. | Out-of-vault refused with 0 LLM calls; `"AutoPings"` rescued via FTS5 hybrid search. | Both automated tests & live SSE stream (`cited_indices: [1, 2]`) passed. | **Pass** |
| **TC-04** | `FR-08`, `FR-09` | Stream RAG answer; inject mid-stream failure after token 1. | `StreamInterruptedError` halts stream without switching provider. | `test_rag_sse_streaming_and_mid_stream_interruption_boundary` passed. | **Pass** |
| **TC-05** | `NFR-03` | Set `privacy_mode="local_only"` with Groq key present and Ollama offline; call `/rag/ask`. | Fails closed with HTTP `503` and zero cloud API calls. | `test_settings_secret_isolation_and_local_only_enforcement` passed. | **Pass** |
| **TC-06** | `FR-10`–`FR-12` | Compute connections, explain, edit note to invalidate cache, cluster & synthesize insights, build graph. | Hash-cached explanations invalidate cleanly; typed graph edges built. | Both tests in `test_discovery_phase4.py` passed. | **Pass** |
| **TC-07** | Section 5 | Lock eval questions, attempt post-lock edit, run retrieval benchmark, grade claims, record timing. | Post-lock edit rejected; deduplicated `Hit@K`/`Recall@K`/`MRR` computed. | Both tests in `test_connections_insights_eval.py` passed. | **Pass** |
| **TC-08** | `NFR-06` | Validate `Host`, `Origin`, CSRF header, preflight, DNS rebinding, and log redaction. | Invalid origins/hosts rejected (`403`); secrets redacted in logs. | All 9 tests in `test_security_and_secrets.py` passed. | **Pass** |
| **TC-09** | `NFR-06` | Request all 4 exported routes, legacy deleted routes, `/api/*` 404, and `../.env` traversal probes. | Exported routes `200`; deleted routes `404`; `/api/*` JSON `404`; traversal blocked. | All 3 tests in `test_static_export_serving.py` passed. | **Pass** |
| **TC-10** | `NFR-05` | Run 100-note / 300-chunk real MiniLM + Chroma + FTS5 benchmark (`benchmark_nfr05.py`). | Meet `<5s` load, `<15s` ingest, `<50ms` semantic, `<20ms` keyword targets. | `0.461s` load, `14.665s` ingest, `23.74ms` semantic, `6.53ms` FTS5. | **Pass** |

*Table 9: Test Cases and Verification Summary (`TC-01` – `TC-10`).*

**Test Outcomes Summary:** **42 / 42 automated pytest tests passed** (`0` failed, `0` skipped), `ruff check .` passed (`All checks passed!`), `tsc --noEmit` passed (`0` errors), and `eslint` passed (`0` errors, `0` warnings).

---

## 6. Results and Discussion

### 6.1 Implemented Features and Results

All planned features—including the core PKM workspace, hybrid search comparison, grounded streaming RAG, knowledge discovery (connections, topic insights, interactive 2D map), privacy-enforced LLM routing, and Section 5 Evaluation Lab—were implemented and verified in single-port mode (`http://127.0.0.1:8001`).

> *[Insert key application screenshots here (Notes `/`, Chat `/ask` with highlighted `[1]` source scroll, Map & Topic Insights `/graph`, and Evaluation Lab `/evaluation`) with figure numbers and descriptive captions.]*

| Benchmark Metric (`100` Notes / `300` Chunks) | Target (`NFR-05`) | Measured Result | Status |
| :--- | :--- | :--- | :--- |
| Cached `all-MiniLM-L6-v2` weight load *(excl. one-time PyTorch import)* | `< 5.0 s` | **`0.461 s`** *(+ `11.30 s` PyTorch boot)* | **Pass** |
| Batch ingest + chunk + ChromaDB + FTS5 index | `< 15.0 s` | **`14.665 s`** | **Pass** |
| Warm semantic search (top-10, 20-query mean / p95) | `< 50 ms` | **`23.74 ms`** (p95 **`24.87 ms`**) | **Pass** |
| Keyword FTS5 BM25 search (top-10, 20-query mean / p95) | `< 20 ms` | **`6.53 ms`** (p95 **`7.09 ms`**) | **Pass** |
| 2D Knowledge Map build (`100` nodes, `384` edges) | — | **`32.42 ms`** | Fast |
| Pairwise Connection Discovery (`100` notes, `750` pairs) | — | **`474.8 ms`** | Fast |

*Table 10: Verified `NFR-05` Performance Benchmarks (`tests/benchmark_nfr05.py`).*

### 6.2 Evaluation Against Requirements

| Requirement ID | Target / Acceptance Criterion | Observed Result | Evaluation |
| :--- | :--- | :--- | :--- |
| `FR-01` – `FR-05` | Import/sync `.md`/`.pdf`/`.txt`, parse metadata, chunk, embed locally (384-d), store in ChromaDB. | `12` live notes (`650` chunks) + `100`-note benchmark indexed; 3-hash conflict matrix & zero-downtime cutover verified. | **Met** |
| `FR-06` | Semantic search & side-by-side FTS5 comparison. | `Compare Search` displays AI Meaning vs. Exact Word Match (`23.74 ms` vs `6.53 ms`), overlap counts, and deep links. | **Met** |
| `FR-07` – `FR-09`, `FR-13` | Hybrid retrieval, grounded RAG with `[N]` citations, refusal gate, and jump-to-source scrolling. | Streaming & JSON RAG verified (`explain what autopings is` → `936 ms`, `[1][2]` citations, smooth scroll to passage); out-of-vault refused. | **Met** |
| `FR-10` – `FR-12` | Related notes, cached explanations, cross-note topic insights. | Related notes + inline Explain in Notes Inspector; Topic Groups & cited Summaries in `/graph?view=insights`; 2D Knowledge Map delivered ahead of Future Work. | **Met** |
| `NFR-01` – `NFR-06` | 100-note capacity, citations, local privacy fail-closed, refusal, latency targets, modular ports. | `42/42` pytest pass, `100`-note benchmarks pass all thresholds, `local_only` fails closed (`503`), single-port `out/` serving verified. | **Met** |

*Table 11: Requirements Traceability & Evaluation Matrix.*

### 6.3 Discussion

Combining SQLite FTS5 with ChromaDB semantic search proved essential not only for side-by-side comparison (`FR-06`) but also inside the RAG pipeline itself: pure dense embeddings (`all-MiniLM-L6-v2`) scored proper nouns such as `"AutoPings"` slightly below the `0.25` refusal threshold (`0.237`), whereas FTS5 rescue surfaced the exact configuration passages immediately without relaxing the refusal gate for genuinely unrelated queries.

From a usability perspective, consolidating an initial 9-page layout down to **4 clean routes (`Notes`, `Chat`, `Map`, `Eval Lab`) + a global `Settings` modal**, moving to a calm 2-pane default in Notes, and replacing developer terminology (`FTS5`, `SSE`, `Top 6 chunks`, SHA hashes) with plain-English labels markedly reduced visual clutter for non-technical users while keeping every advanced capability accessible on demand.

### 6.4 Challenges and Mitigations

| Challenge | Impact | Action Taken | Outcome / Remaining Issue |
| :--- | :--- | :--- | :--- |
| **Proper-noun false refusals in pure semantic RAG** | Queries about specific names/identifiers (e.g., `"AutoPings"`) scored `0.237 < 0.25` and triggered the refusal gate. | Added `_fts_keyword_rescue_hits` in `RAGService` to merge active FTS5 keyword matches into candidate chunks. | Resolved; exact terms are retrieved & cited while out-of-vault queries still refuse. |
| **Reasoning model `max_tokens` exhaustion** | `Test Active LLM` (`max_tokens=32`) returned empty `reply_preview: ""` on `openai/gpt-oss-20b`. | Raised `test-llm` budget to `256` tokens (`reasoning_effort="low"`) and RAG budget to `2048` tokens. | Resolved; health check reliably returns `"OK"`. |
| **Multi-block chunk scroll mismatch** | Clicking **View in note** failed to scroll when a chunk spanned heading + HTML anchor + fenced code block. | Updated `PlatformMarkdown` to match against normalized candidate lines inside `highlightSnippet` and scroll via `requestAnimationFrame`. | Resolved; both `[N]` source cards and note passages scroll into view. |
| **ChromaDB 1.x Windows HNSW transient file lock** | Concurrent test queries occasionally hit `Nothing found on disk` or `WinError 32`. | Added per-store `threading.Lock()`, bounded 3-attempt retry, and `ignore_cleanup_errors=True` in test cleanup. | Resolved; `42/42` pytest tests pass reliably on Windows. |
| **UI route sprawl & desktop horizontal squeeze** | 9 routes and 4 simultaneous columns squeezed the note canvas and exposed jargon to non-technical users. | Consolidated to 4 routes + `⌘,` Settings modal, defaulted Notes to 2 panes with on-demand overlay Inspector, and simplified UI copy. | Resolved; verified via clean static export and live smoke tests. |

*Table 12: Challenges and Mitigations.*

### 6.5 Limitations and Future Improvements

1. **Scanned PDF OCR Support (High Priority):** Integrate optional local OCR (e.g., Tesseract / `pypdfium2`) for image-only PDFs that currently surface a non-OCR warning.
2. **Cross-Encoder Reranking (Medium Priority):** Add a lightweight local cross-encoder reranker after hybrid semantic + FTS5 candidate retrieval to further boost precision on large (`1,000+` note) vaults.
3. **Bangla & Multilingual Embeddings (Medium Priority):** Offer a multilingual embedding model option in Settings for bilingual personal vaults.
4. **Web Clipper & Weekly Digest (Low Priority):** Add a browser extension or URL clipper and scheduled local topic digests.

---

## 7. Student Contributions and Team Collaboration

*(Note: Update team member names, student IDs, and percentage splits below to match your designated SE331 cover page before final submission.)*

### 7.1 Individual Contribution Matrix

| Member / Role | Requirements & Analysis | Design | Implementation | Documentation / Presentation |
| :--- | :--- | :--- | :--- | :--- |
| **Kayes** *(Primary Developer)* | Authored proposal, `FR-01`–`FR-13`, `NFR-01`–`NFR-06`, and Section 5 evaluation protocol. | Designed Hexagonal architecture, SQLite + ChromaDB schema, security middleware, and 4-route UI/UX. | Implemented FastAPI services, hybrid RAG, Next.js frontend, 2D Knowledge Map, Eval Lab, and 42 pytest tests. | Authored `README.md`, `SE331_Lab_Report.md`, benchmark scripts, and live demo setup. |
| *[Teammate 2, if applicable]* | *[Specify exact contribution]* | *[Specify exact contribution]* | *[Specify exact contribution]* | *[Specify exact contribution]* |
| *[Teammate 3, if applicable]* | *[Specify exact contribution]* | *[Specify exact contribution]* | *[Specify exact contribution]* | *[Specify exact contribution]* |

*Table 13: Individual Contribution Matrix.*

---

## 8. Conclusion

Personal digital note archives quickly outgrow manual folders and literal keyword search, making it difficult to rediscover old insights or connect ideas across documents. **AI Second Brain** solves this problem through a local-first, privacy-enforced PKM platform built with Next.js 15, FastAPI, SQLite WAL + FTS5, ChromaDB, and local `all-MiniLM-L6-v2` embeddings. All thirteen functional requirements (`FR-01`–`FR-13`) and six non-functional requirements (`NFR-01`–`NFR-06`) were achieved and verified through **42 passing automated tests** and **100-note performance benchmarks** (`23.74 ms` semantic search, `6.53 ms` keyword search, `14.665 s` batch ingestion). Beyond the original proposal, the delivered system includes an interactive 2D Knowledge Map with a monochrome minimap, hybrid FTS5 rescue for exact terms, and a streamlined 4-route non-technical interface. The most valuable next step is adding optional local OCR for scanned PDFs and cross-encoder reranking as vaults scale beyond 1,000 notes.
