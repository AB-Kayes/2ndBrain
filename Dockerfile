# Stage 1: Build Next.js static export (`out/`)
FROM node:22-slim AS frontend-builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY next.config.ts tsconfig.json postcss.config.mjs components.json ./
COPY src ./src

RUN npm run build:single

# Stage 2: Python 3.12 + uv runtime serving FastAPI API + static `out/`
FROM python:3.12-slim AS runtime

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    BACKEND_HOST=0.0.0.0 \
    ENVIRONMENT=production \
    EMBEDDING_PROVIDER=gemini

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY main.py ./
COPY adapters ./adapters
COPY api ./api
COPY application ./application
COPY config ./config
COPY domain ./domain
COPY infra ./infra
COPY ports ./ports
COPY scripts ./scripts
COPY --from=frontend-builder /app/out ./out

RUN mkdir -p /app/data/vault /app/data/chroma

EXPOSE 8001

CMD ["uv", "run", "--no-sync", "python", "scripts/run_backend.py"]
