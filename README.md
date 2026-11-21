# AI Second Brain

Personal AI-powered knowledge management system built in a unified single-root repository (`Next.js 15.5.29` + `React 18.3.1` + `FastAPI` + `ChromaDB` + `sentence-transformers/all-MiniLM-L6-v2` + `SQLite FTS5`).

## Prerequisites
- **Node.js `22.12.0`** (`.nvmrc`, satisfies npm 11 `^20.17.0 || >=22.9.0`)
- **Python `3.12`** managed via `uv` (`uv venv --python 3.12`)
- Optional local inference: **Ollama** (`llama3.1:8b`)

## Unified Root Architecture Rules
1. Next.js App Router lives strictly under `src/app/` (never create a root `app/` directory).
2. Tailwind CSS v4 (`src/app/globals.css`) scopes scanning strictly via `@import "tailwindcss" source("../");`.
3. Backend listens on `BACKEND_HOST=127.0.0.1` and `BACKEND_PORT=8001` (avoiding AutoPings `:8000`). Frontend dev listens on `FRONTEND_PORT=3000`.
4. Secrets (`GROQ_API_KEY`, `GEMINI_API_KEY`) live exclusively in `.env` and are never emitted in logs or `GET /api/v1/settings`.

## Quick Start (Development)
```powershell
uv venv --python 3.12
uv sync
npm install
npm run dev
```

## Single-Port Production Build
```powershell
npm run build:single
npm run start:single
```

## Verification Commands
```powershell
npm run test:backend
npm run lint:backend
npm run typecheck
npm run lint
```

## Post-Capstone Upgrade Path (Next.js 15 -> Next.js 16 + React 19)
Next.js `15.5.29` + React `18.3.1` are pinned intentionally for 1:1 compatibility with components reused from `nexus-management` (security maintenance continues through Jan 31, 2027). Before upgrading to Next.js 16 / React 19:
1. Upgrade `react` & `react-dom` to `^19`, `next` & `eslint-config-next` to `^16`, and `@types/react` / `@types/react-dom` to `^19`.
2. Verify Radix UI and `cmdk` / `recharts` peer versions support React 19 without `forwardRef` deprecations.
3. Update `eslint.config.mjs` to Next 16's native flat config export (replacing `FlatCompat`).
