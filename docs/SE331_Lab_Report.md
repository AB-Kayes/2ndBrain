# AI Second Brain

**Course:** SE331  
**Group:** G8  
**Project Type:** Lab / Capstone Project Report  
**Submitted By:**  
- **232-35-632** — Arif Ben Kayes  
- **232-35-371** — Habib Al Fahad  
- **232-35-793** — Sazin  

**Date:** December 2026  

---

## Table of Contents

1. Abstract
2. 1. Introduction
3. 2. Requirements Analysis
4. 3. Software Requirements Specification (SRS)
5. 4. System Design
6. 5. Implementation
7. 6. Results and Discussion
8. 7. Student Contributions and Team Collaboration
9. 8. Conclusion

### List of Figures and Tables

- **Figure 1:** System Architecture
- **Figure 2:** Database Entity Relationship Diagram (ERD)
- **Figure 3:** Data Flow Diagram (DFD)
- **Table 1:** Intended Users and Stakeholders
- **Table 2:** Functional Requirements
- **Table 3:** Non-Functional Requirements
- **Table 4:** Constraints, Assumptions, and Dependencies
- **Table 5:** User Classes and Characteristics
- **Table 6:** Use Cases
- **Table 7:** Technology Stack
- **Table 8:** Test Cases and Verification
- **Table 9:** Evaluation Against Requirements
- **Table 10:** Challenges and Mitigations
- **Table 11:** Individual Contribution Matrix

---

## Abstract

Students and knowledge workers store large amounts of digital notes across courses and projects, but finding old information and noticing related ideas becomes difficult as a collection grows. Traditional keyword search fails when the user forgets the exact words used, while manually linking every note takes too much time. **AI Second Brain** is a local-first personal knowledge management web application that helps users search, connect, and ask questions across their own notes.

The system is built with **Next.js (React, TypeScript)** on the frontend and **FastAPI (Python)** on the backend. Notes are stored locally in **SQLite** (with FTS5 full-text search) and **ChromaDB** using local **`all-MiniLM-L6-v2`** embeddings. Key features include Markdown, PDF, and text import, safe read-only Obsidian folder sync, meaning-based and keyword search comparison, cited AI question answering with out-of-vault refusal, suggested note connections with explanations, topic summaries, an interactive knowledge map, and an evaluation lab. All core features and automated tests passed, showing that local AI retrieval and grounded question answering can work reliably without giving up control of personal notes.

---

## 1. Introduction

### 1.1 Background

People regularly write notes in tools like Obsidian, Notion, and Google Docs. While these tools make it easy to save text, they mostly act as passive storage. Once a user has dozens or hundreds of notes, remembering where a concept was written—or seeing how two separate notes relate—becomes slow and frustrating. Modern sentence embeddings and Retrieval-Augmented Generation (RAG) allow a personal note system to understand meaning rather than just matching exact words.

### 1.2 Problem Statement

Users with growing personal note collections face four main problems:
- **Exact-word search misses related notes:** Keyword search fails when a query uses different words from the note.
- **Hidden connections go unnoticed:** Related ideas written in different files stay disconnected unless linked manually.
- **Reading multiple notes takes time:** Combining information across several notes to answer a question is slow.
- **Generic AI tools lack trust:** Uploading personal notes to external chatbots raises privacy concerns and often produces answers without clear source references.

### 1.3 Project Objectives

- **Overall Objective:** Build a local-first AI personal knowledge management application that helps users find, connect, and understand information in their own notes.
- **Specific Objectives:**
  1. Allow users to import Markdown, PDF, and text files and index them into searchable chunks.
  2. Support both meaning-based (semantic) search and exact keyword search, and combine them for accurate question answering.
  3. Generate grounded answers with clickable source citations and refuse questions that are not supported by the notes.
  4. Discover related notes, explain why they connect, and summarize topic groups.
  5. Measure retrieval accuracy, answer groundedness, connection usefulness, and time saved.

### 1.4 Scope and Limitations

**Included:** Importing `.md`, `.txt`, and `.pdf` files, editing Markdown notes, read-only Obsidian folder sync, local embeddings and vector storage, semantic vs. keyword search, cited AI chat (supporting local Ollama or cloud Groq/Gemini APIs), related note discovery, topic summaries, a 2D knowledge map, and an evaluation view.

**Excluded / Limitations:** Multi-user accounts, real-time collaboration, mobile apps, OCR for scanned image-only PDFs, and automatic editing of external Obsidian folders.

### 1.5 Intended Users and Stakeholders

| User / Stakeholder | Role or Need | Expected Interaction |
| :--- | :--- | :--- |
| **Student / Knowledge Worker** | Wants to quickly find notes, ask questions, and discover links across study or work files. | Imports notes, searches by meaning or keyword, chats with notes, and explores the map. |
| **Course Instructor / Evaluator** | Evaluates system design, requirements coverage, and test results. | Reviews the report, tests the live application, and checks evaluation metrics. |

*Table 1: Intended Users and Stakeholders.*

---

## 2. Requirements Analysis

### 2.1 Functional Requirements

| ID | Requirement (The system shall…) | Priority | Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-01** | The system shall allow users to import Markdown, PDF, and text files or sync an Obsidian folder without modifying the original folder. | Must | Imported notes appear in the workspace and external files remain unchanged. |
| **FR-02** | The system shall parse imported notes and extract titles, tags, headings, and internal links. | Must | Metadata is saved in SQLite and displayed alongside the note. |
| **FR-03** | The system shall split notes into smaller searchable passages (chunks). | Must | Each note is divided into ordered chunks with heading and page info. |
| **FR-04** | The system shall generate semantic embeddings for note chunks locally. | Must | Local model creates 384-dimensional vectors without external calls. |
| **FR-05** | The system shall store embeddings in a persistent vector database. | Must | Vectors are saved in ChromaDB and remain available after restart. |
| **FR-06** | The system shall support semantic search and side-by-side comparison with keyword search. | Must | Search returns ranked results from both engines with matching snippets. |
| **FR-07** | The system shall retrieve relevant note passages for a user's question. | Must | Top matching passages are retrieved using semantic and keyword matching. |
| **FR-08** | The system shall generate answers using retrieved passages and an LLM. | Must | Answers are generated from retrieved context and stream to the chat view. |
| **FR-09** | The system shall attach clickable source citations to answers and refuse unsupported questions. | Must | Answers include `[1]`, `[2]` citations; unrelated questions are refused cleanly. |
| **FR-10** | The system shall find semantically related note pairs that are not yet linked. | Must | Related pairs appear with similarity scores and link status. |
| **FR-11** | The system shall explain why two suggested notes are related on demand. | Should | Clicking Explain produces and caches a short explanation of the link. |
| **FR-12** | The system shall group related notes by topic and generate cross-note summaries. | Should | Topic groups are detected and summarized with source links. |
| **FR-13** | The system shall let users open and scroll to the exact source passage behind any AI result. | Must | Clicking a citation opens the source note and highlights the passage. |

*Table 2: Functional Requirements.*

### 2.2 Non-Functional Requirements

| ID | Quality Attribute | Requirement / Measurable Target | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-01** | Capacity | Handle 50–100+ notes smoothly on a standard laptop. | 100-note benchmark test |
| **NFR-02** | Attribution | Every answer must show source citations and the AI model used. | Automated RAG tests |
| **NFR-03** | Privacy | Notes and vectors stay local; offline mode must block cloud AI calls. | Privacy mode unit test |
| **NFR-04** | Reliability | Refuse out-of-vault questions before calling an LLM. | Out-of-vault refusal test |
| **NFR-05** | Performance | Ingest 100 notes in `< 15s`; semantic search `< 50ms`; keyword search `< 20ms`. | Benchmark measurement |
| **NFR-06** | Maintainability | Keep AI and database adapters modular and easy to replace. | Code review & test suite |

*Table 3: Non-Functional Requirements.*

### 2.3 Constraints, Assumptions, and Dependencies

| Type | Description | Impact / Mitigation |
| :--- | :--- | :--- |
| **Constraint** | Must run locally without external database servers. | Uses embedded SQLite and local ChromaDB storage. |
| **Assumption** | Uploaded PDFs contain selectable text rather than scanned images. | Image-only PDFs display a clear warning during import. |
| **Dependency** | Cloud AI requires API keys; offline AI requires local Ollama. | Supports switching between Ollama, Groq, and Gemini in Settings. |

*Table 4: Constraints, Assumptions, and Dependencies.*

---

## 3. Software Requirements Specification (SRS)

### 3.1 Product Perspective

AI Second Brain is a standalone, single-user web application. The Next.js frontend communicates with a local FastAPI backend over localhost REST and streaming endpoints. In production mode, FastAPI serves the built frontend directly on a single port (`127.0.0.1:8001`).

### 3.2 Product Functions

- **Notes:** Create, import, sync, read, edit, filter, and search notes by meaning or exact words.
- **Chat:** Ask questions across all notes or a single note, inspect clickable sources, and view chat history.
- **Map & Topic Insights:** Explore note connections visually on a 2D map or view automatically grouped topic summaries.
- **Evaluation Lab:** Run retrieval benchmarks, review answer groundedness, rate connection quality, and compare manual vs. AI search times.

### 3.3 User Classes and Characteristics

| User Class | Technical Experience | Permissions / Responsibilities |
| :--- | :--- | :--- |
| **General User** | Basic to Intermediate | Imports notes, searches, chats with AI, and views the knowledge map. |
| **Evaluator / Admin** | Intermediate to Advanced | Configures AI keys or offline mode and runs evaluation benchmarks. |

*Table 5: User Classes and Characteristics.*

### 3.4 External Interface Requirements

- **User Interface:** Clean web workspace with a left navigation bar, note list, reading/editing area, on-demand details panel, and light/dark themes.
- **Hardware Interface:** Standard desktop or laptop computer (no GPU required).
- **Software Interface:** Windows/macOS/Linux, Python 3.12, Node.js 22, SQLite 3 (FTS5), ChromaDB, `sentence-transformers`, and optional Ollama.
- **Communication Interface:** Localhost HTTP/JSON and Server-Sent Events (SSE) between frontend and backend.

### 3.5 Data Requirements and Business Rules

- Notes are stored as managed files alongside SQLite metadata (`notes`, `note_tags`, `note_wikilinks`, `note_chunks_meta`, `qa_history`, `note_connections`, `insights`) and ChromaDB vectors.
- Edited notes keep their previous search index active until the new version finishes embedding and commits safely.
- External Obsidian folders are never modified.
- API keys are stored locally in `.env` and are never returned to the browser.

### 3.6 Use Cases

| Use Case ID / Name | Primary Actor | Preconditions | Main Success Flow | Alternative / Exception Flow | Postconditions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UC-01: Import Notes** | User | App running; files selected. | 1. Open Import.<br>2. Choose files or Obsidian folder.<br>3. Confirm import. | Unreadable or scanned PDF shows a warning. | Notes are saved and indexed for search and chat. |
| **UC-02: Search Notes** | User | At least 1 indexed note. | 1. Enter query.<br>2. Pick Meaning or Exact mode.<br>3. Click a result. | No hits found; user tries AI Meaning search. | Note opens and scrolls to the matched passage. |
| **UC-03: Ask AI Chat** | User | Indexed notes; AI configured. | 1. Type question.<br>2. Stream answer.<br>3. Click `[1]` source to view note. | Question outside notes → system refuses without guessing. | Cited answer displayed and saved to history. |
| **UC-04: View Map & Insights** | User | 2+ indexed notes. | 1. Open Map.<br>2. Click a note circle or switch to Topic Insights.<br>3. Summarize a topic. | Few links → lower match slider. | Connections and topic summaries displayed. |

*Table 6: Use Cases.*

### 3.7 Acceptance Criteria

The system is complete when all `FR-01`–`FR-13` and `NFR-01`–`NFR-06` requirements work in the live application, all automated tests pass, and the 100-note performance benchmark meets its latency targets.

---

## 4. System Design

### 4.1 Design Overview and Architecture

The backend uses a **Layered / Ports-and-Adapters** architecture so storage, embeddings, and AI providers remain cleanly separated from business logic. The frontend is a modular **Next.js** web interface communicating with FastAPI over localhost HTTP.

```mermaid
flowchart TB
  UI["Frontend (Next.js / React)\nNotes · Chat · Map & Insights · Eval Lab"]
  API["Backend API (FastAPI + Security Middleware)"]
  SVC["Core Services\nVault · Search · RAG · Connections · Insights · Map · Eval"]
  DB["SQLite + FTS5\n(Metadata, History, Keyword Index)"]
  VEC["ChromaDB + MiniLM\n(Local Embeddings & Vector Search)"]
  LLM["LLM Providers\n(Local Ollama · Groq · Gemini)"]

  UI --> API --> SVC
  SVC --> DB
  SVC --> VEC
  SVC --> LLM
```

*Figure 1: System Architecture.*

### 4.2 Database Design – Entity Relationship Diagram (ERD)

```mermaid
erDiagram
  notes ||--o{ note_tags : has
  notes ||--o{ note_wikilinks : links
  notes ||--o{ note_chunks_meta : contains
  notes ||--o{ note_connections : connects
  eval_questions ||--o{ eval_timing_trials : timed_by
  eval_questions ||--o{ eval_groundedness_reviews : reviewed_by

  notes {
    TEXT id PK
    TEXT title
    TEXT relative_path
    TEXT file_type
    TEXT content_hash
    TEXT indexed_hash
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
    INTEGER chunk_index
    TEXT heading_path
    TEXT text
  }
  note_connections {
    TEXT id PK
    TEXT note_a_id FK
    TEXT note_b_id FK
    REAL similarity
    TEXT explanation
    INTEGER user_rating
  }
  qa_history {
    TEXT id PK
    TEXT question
    TEXT answer
    INTEGER grounded
    INTEGER refused
    TEXT provider_used
  }
  insights {
    TEXT id PK
    TEXT cluster_label
    TEXT summary_markdown
    REAL cohesion_score
  }
```

*Figure 2: Database Entity Relationship Diagram (ERD).*

### 4.3 Data Flow Diagram (DFD)

```mermaid
flowchart LR
  User["User"] -- "Upload / Edit" --> Ingest["1. Parse & Index"]
  Ingest --> DB[("SQLite + FTS5")]
  Ingest --> Vector[("ChromaDB")]

  User -- "Search / Question" --> Retrieve["2. Hybrid Retrieval"]
  DB --> Retrieve
  Vector --> Retrieve
  Retrieve -- "Below Threshold" --> Refuse["Refuse Answer"]
  Retrieve -- "Relevant Passages" --> Generate["3. Grounded LLM"]
  Generate -- "Cited Answer" --> User
```

*Figure 3: Data Flow Diagram (DFD).*

### 4.4 User Interface and User Experience (UI/UX) Design

The interface is organized around **4 main views** plus a **Settings** dialog so non-technical users are not overwhelmed:
- **Notes (`/`):** A calm two-pane workspace with a collapsible note list, unified search bar (Filter, Meaning, Exact, and Side-by-Side Compare), Markdown reader/editor, and an optional side panel for Related Notes and Details.
- **Chat (`/ask`):** A focused Q&A screen with starter prompt chips, answer depth selector, clickable `[N]` source cards that scroll directly to the matching passage, and saved history.
- **Map (`/graph`):** An interactive 2D map of note links and AI connections, with a toggle to view **Topic Insights** (auto-detected topic groups and summaries).
- **Eval Lab (`/evaluation`):** A dedicated evaluation screen for running retrieval benchmarks, grading claim groundedness, rating connections, and timing search tasks.

### 4.5 API and Module Design

- **Notes & Sync (`/api/v1/notes/*`):** Upload files/folders, create/edit/delete notes, preview and apply Obsidian sync.
- **Search (`/api/v1/search/*`):** Semantic search, FTS5 keyword search, and side-by-side comparison.
- **RAG Chat (`/api/v1/rag/*`):** Streaming and non-streaming grounded Q&A plus history management.
- **Discovery (`/api/v1/connections`, `/insights`, `/graph`):** Pairwise note connections, explanations, topic clusters, summaries, and graph data.
- **Settings & Evaluation (`/api/v1/settings/*`, `/api/v1/eval/*`):** Privacy mode, model selection, API key updates, and benchmark endpoints.

### 4.6 Security and Privacy Design

- **Local-Only Access:** Backend middleware restricts requests to `localhost` / `127.0.0.1` and checks a custom request header on data-modifying requests.
- **Secret Protection:** API keys are stored only in `.env`, never returned in API responses, and redacted from logs.
- **Offline Privacy Enforcement:** In `Private (Offline Only)` mode, cloud providers are blocked and only local Ollama is allowed.
- **Safe File Handling:** Path traversal and symlinks are rejected during upload and Obsidian sync.

---

## 5. Implementation

### 5.1 Technology Stack and Development Environment

| Layer / Purpose | Technology and Version | Reason for Selection |
| :--- | :--- | :--- |
| **Frontend** | Next.js 15.5, React 18.3, TypeScript, Tailwind CSS v4 | Fast responsive UI with static export support. |
| **Backend** | Python 3.12, FastAPI, Uvicorn | Clean async API and streaming support. |
| **Database & Vectors** | SQLite 3 (FTS5), ChromaDB | Lightweight local storage for text, metadata, and vectors. |
| **AI & Parsing** | `all-MiniLM-L6-v2`, Ollama, Groq, Gemini, `pypdf` | Local embeddings with flexible offline or cloud LLMs. |
| **Tools** | `uv`, Node.js 22, Git, `pytest`, `eslint`, `ruff` | Dependency management, linting, and automated testing. |

*Table 7: Technology Stack.*

### 5.2 Project Structure and Module Breakdown

- `api/` — FastAPI routes, request validation, and localhost security middleware.
- `application/` — Core logic for parsing, chunking, indexing, search, RAG, connections, insights, graph, and evaluation.
- `domain/` & `ports/` — Data models, error types, and interfaces for embeddings, vectors, and LLMs.
- `adapters/` & `infra/` — SQLite database, ChromaDB vector store, local MiniLM embedder, and LLM clients.
- `config/` — Settings, model capabilities, and `.env` secret writer.
- `src/` — Next.js pages (`/`, `/ask`, `/graph`, `/evaluation`) and reusable UI components.
- `tests/` — Automated unit, integration, security, and performance tests.

### 5.3 Algorithms and Pseudocode

#### Algorithm 1: Safe Versioned Note Indexing

- **Purpose:** Index or update a note without breaking search if an error happens midway.
- **Input:** `note_id`, `content`, `title`. **Output:** Updated indexed note.
- **Preconditions:** Valid note file in vault; embedder and vector store ready.

```text
BEGIN
  parsed <- parse_note(content, title)
  new_hash <- sha256(content)
  chunks <- split_into_chunks(note_id, new_hash, parsed)
  vectors <- embed_texts(chunks)
  save_to_vector_store(chunks, vectors)
  IF verify_saved(note_id, new_hash) IS FALSE THEN
    rollback_new_vectors(note_id, new_hash)
    RETURN Error
  END IF
  UPDATE_SQLITE_METADATA_AND_FTS5(note_id, new_hash, parsed, chunks)
  delete_old_vectors(note_id, except = new_hash)
  RETURN updated_note
END
```

- **Time Complexity:** $O(C + \log N)$ per note ($C$ chunks, $N$ total vectors in index).
- **Space Complexity:** $O(C)$ for holding the note's chunk embeddings during indexing.

#### Algorithm 2: Hybrid RAG Retrieval with Refusal Gate

- **Purpose:** Find relevant passages using both semantic similarity and exact keyword matching, refusing unrelated questions.
- **Input:** `question`, `top_k`. **Output:** Cited answer or refusal message.
- **Preconditions:** Vault contains indexed notes.

```text
BEGIN
  semantic_hits <- search_vectors(embed(question), top_k * 4)
  keyword_hits <- search_fts5(clean_terms(question))
  candidates <- merge_and_deduplicate(semantic_hits, keyword_hits)
  IF candidates IS EMPTY OR max_score(candidates) < threshold THEN
    RETURN "Not enough information in your notes to answer this question."
  END IF
  RETURN generate_cited_answer(question, top_k(candidates))
END
```

- **Time Complexity:** $O(\log N + K \log K)$ for $N$ indexed chunks and $K$ candidates.
- **Space Complexity:** $O(K)$ for ranking candidate passages.

### 5.4 Key Implementation Details

- **Zero-Downtime Updates:** Editing a note creates new vectors under the new content hash before switching the active hash in SQLite, ensuring search never sees missing or duplicate chunks.
- **Hybrid Retrieval Rescue:** Combining ChromaDB semantic hits with SQLite FTS5 keyword matches ensures exact product names or terms are retrieved even when dense embeddings score them slightly below the similarity cutoff.
- **Model Compatibility:** The model registry tracks which parameters each LLM supports (such as omitting `temperature` on newer Gemini models or giving reasoning models enough token budget).

### 5.5 Deployment and Configuration

- **Development Mode:** Run `npm run dev` to start the backend (`127.0.0.1:8001`) and frontend (`localhost:3000`) together.
- **Single-Port Mode:** Run `npm run build:single` followed by `npm run start:single` to serve both the UI and API from `http://127.0.0.1:8001`.
- **Configuration:** Non-secret settings are saved in `data/settings.json`; API keys are placed in `.env` (or added through the Settings dialog) and never included in source control.

### 5.6 Testing and Verification

| Test Case ID | Requirement ID | Test Scenario / Steps | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-01** | `FR-01`–`FR-05` | Import Markdown and blank PDF; test crash recovery. | Markdown indexes cleanly; blank PDF shows warning. | Passed all vault and parser tests. | **Pass** |
| **TC-02** | `FR-06` | Run side-by-side semantic vs. FTS5 search. | Both engines return ranked hits and snippets. | Passed semantic vs. keyword test. | **Pass** |
| **TC-03** | `FR-07`–`FR-09` | Ask in-vault exact-term question and out-of-vault question. | In-vault returns `[1][2]` citations; out-of-vault refuses. | Passed automated & live tests. | **Pass** |
| **TC-04** | `NFR-03` | Enable offline-only mode with Ollama stopped; ask question. | Blocks cloud APIs and returns offline error. | Passed privacy enforcement test. | **Pass** |
| **TC-05** | `FR-10`–`FR-12` | Compute note pairs, explain link, generate topic clusters. | Explanations cached; topic clusters grouped. | Passed discovery tests. | **Pass** |
| **TC-06** | `NFR-05` | Run 100-note / 300-chunk performance benchmark. | Meet `<15s` ingest and `<50ms` search targets. | `14.67s` ingest; `23.74ms` search. | **Pass** |

*Table 8: Test Cases and Verification.*

**Test Summary:** All **42 automated pytest tests** passed, and TypeScript, ESLint, Ruff, and the production static build completed with **0 errors**.

---

## 6. Results and Discussion

### 6.1 Implemented Features and Results

All core features—note import and editing, meaning-based vs. exact-word search comparison, grounded streaming AI chat with clickable source scrolling, related note explanations, topic summaries, interactive 2D knowledge map, and the Evaluation Lab—were implemented and verified live.

On a 100-note (300-chunk) benchmark using local `all-MiniLM-L6-v2`, ChromaDB, and SQLite FTS5:
- **Cached embedding model load:** `0.461 s` *(target `< 5.0 s`)*
- **100-note batch ingestion:** `14.665 s` *(target `< 15.0 s`)*
- **Warm semantic search mean latency:** `23.74 ms` *(target `< 50 ms`)*
- **Keyword FTS5 search mean latency:** `6.53 ms` *(target `< 20 ms`)*

> *[Insert 3–4 application screenshots here showing Notes, Chat with citations, Map/Topic Insights, and Evaluation Lab.]*

### 6.2 Evaluation Against Requirements

| Requirement ID | Target / Acceptance Criterion | Observed Result | Evaluation |
| :--- | :--- | :--- | :--- |
| `FR-01` – `FR-05` | Import, parse, chunk, embed locally, store in vector DB. | Implemented and tested across `.md`, `.pdf`, `.txt`, and Obsidian sync. | **Met** |
| `FR-06` | Semantic search & keyword comparison. | Side-by-side search with snippets and latency comparison working. | **Met** |
| `FR-07` – `FR-09`, `FR-13` | Hybrid retrieval, cited answers, refusal gate, scroll to source. | Grounded answers cite sources, scroll on click, and refuse out-of-vault queries. | **Met** |
| `FR-10` – `FR-12` | Related notes, explanations, topic summaries. | Implemented in Notes inspector, Map/Topic Insights, and Eval Lab. | **Met** |
| `NFR-01` – `NFR-06` | Capacity, attribution, privacy, reliability, speed, modularity. | 42/42 tests and 100-note benchmarks met all targets. | **Met** |

*Table 9: Evaluation Against Requirements.*

### 6.3 Discussion

The system shows that local embeddings combined with SQLite FTS5 provide fast, accurate retrieval on ordinary hardware. Adding FTS5 keyword rescue to RAG solved a key weakness of pure vector search—finding exact product names or technical terms that dense embeddings sometimes score too low. Simplifying the UI from 9 technical pages down to 4 plain-language views (`Notes`, `Chat`, `Map`, and `Eval Lab`) also made the application much easier for non-technical users to navigate.

### 6.4 Challenges and Mitigations

| Challenge | Impact | Action Taken | Outcome |
| :--- | :--- | :--- | :--- |
| **Proper nouns missed by pure vector search** | Queries with specific names could fall just under the refusal threshold. | Combined FTS5 keyword matching with semantic retrieval in RAG. | Exact terms are found and cited reliably. |
| **Citation click scrolling** | Clicking a source did not always scroll to multi-line code or heading passages. | Matched normalized lines inside each passage and scrolled smoothly into view. | Source cards and note passages scroll cleanly. |
| **Complex multi-page UI** | Too many pages and developer terms made the app confusing. | Consolidated to 4 views and replaced jargon with plain-English labels. | Cleaner, easier-to-use workspace. |

*Table 10: Challenges and Mitigations.*

### 6.5 Limitations and Future Improvements

- **Scanned PDF OCR:** Add local OCR so image-only PDFs can be indexed automatically.
- **Multilingual Embeddings:** Add support for non-English notes such as Bangla.
- **Cross-Encoder Reranking & Web Clipper:** Improve ranking precision on larger vaults (`1,000+` notes) and allow saving web articles directly into the vault.

---

## 7. Student Contributions and Team Collaboration

### 7.1 Individual Contribution Matrix

| Member (ID) | Requirements & Analysis | Design | Implementation | Documentation / Presentation |
| :--- | :--- | :--- | :--- | :--- |
| **Arif Ben Kayes** (`232-35-632`) | Defined problem statement, `FR-01`–`FR-13`, `NFR-01`–`NFR-06`, and evaluation plan. | Designed system architecture, database schema, and 4-view UI/UX. | Built FastAPI backend, hybrid RAG, Next.js frontend, Map, and automated tests. | Prepared technical docs, benchmarks, report structure, and live demo. |
| **Habib Al Fahad** (`232-35-371`) | Assisted in reviewing functional requirements and background literature. | Reviewed UI flow and user-facing labels for clarity. | Assisted with manual feature checks and edge-case testing. | Helped organize report formatting and review documentation. |
| **Sazin** (`232-35-793`) | Helped gather sample study notes and test queries for evaluation. | Provided feedback on layout and presentation structure. | Participated in usability testing and search/chat verification. | Assisted with presentation slides, poster content, and demo prep. |

*Table 11: Individual Contribution Matrix.*

---

## 8. Conclusion

**AI Second Brain** delivers a local-first personal knowledge management platform that helps users search by meaning, ask grounded questions with verifiable citations, and discover hidden relationships across their notes. All 13 functional requirements and 6 non-functional requirements were met, verified by 42 passing tests and 100-note performance benchmarks (`23.74 ms` semantic search, `6.53 ms` keyword search, `14.665 s` ingestion). Adding optional local OCR for scanned PDFs and multilingual embedding support are the most valuable next steps.
