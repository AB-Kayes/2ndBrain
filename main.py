from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from adapters.embed.sentence_transformer_adapter import SentenceTransformerEmbedAdapter
from api.dependencies import build_container
from api.exception_handlers import register_exception_handlers
from api.middleware.security import LocalhostSecurityMiddleware
from api.routers.connections import router as connections_router
from api.routers.evaluation import router as evaluation_router
from api.routers.graph import router as graph_router
from api.routers.health import router as health_router
from api.routers.insights import router as insights_router
from api.routers.notes import router as notes_router
from api.routers.rag import router as rag_router
from api.routers.search import router as search_router
from api.routers.settings import router as settings_router
from config.runtime_settings import load_runtime_settings
from config.settings import Settings, get_settings
from infra.logging_config import setup_logging
from ports.embed_gateway import EmbedGateway
from ports.llm_gateway import LLMGateway
from ports.vector_store import VectorStore

logger = structlog.get_logger(__name__)

_DEFAULT_STATIC_EXPORT_DIR = Path("out")


def _register_static_export(app: FastAPI, export_dir: Path) -> None:
    """Mount Next.js static export (`out/`) with strict API JSON 404 & path-traversal guards."""
    out_root = export_dir.resolve()
    if not out_root.is_dir() or not (out_root / "index.html").is_file():
        return

    next_assets_dir = out_root / "_next"
    if next_assets_dir.is_dir():
        app.mount(
            "/_next",
            StaticFiles(directory=str(next_assets_dir)),
            name="next_static",
        )

    @app.api_route(
        "/api/{rest:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
        include_in_schema=False,
    )
    async def api_not_found(rest: str) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={"detail": f"API route '/api/{rest}' not found"},
        )

    @app.get("/", include_in_schema=False)
    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_static_export(request: Request, full_path: str = "") -> Response:
        # Strict API precedence (belt-and-suspenders guard)
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "API route not found"})

        # Reject path traversal, null bytes, or Windows backslash escapes
        raw_url_path = request.url.path
        if (
            "\x00" in full_path
            or "\\" in full_path
            or ".." in full_path.split("/")
            or ".." in raw_url_path
        ):
            return JSONResponse(status_code=400, content={"detail": "Invalid path"})

        cleaned = full_path.strip("/")
        if not cleaned:
            return FileResponse(out_root / "index.html")

        # 1. Exact static file inside out/ (e.g., notes/index.txt, favicon.ico, robots.txt)
        candidate = (out_root / cleaned).resolve()
        if not candidate.is_relative_to(out_root):
            return JSONResponse(status_code=400, content={"detail": "Invalid path"})

        if candidate.is_file():
            return FileResponse(candidate)

        # 2. Trailing-slash directory index (e.g., /notes -> out/notes/index.html)
        dir_index = (candidate / "index.html").resolve()
        if dir_index.is_relative_to(out_root) and dir_index.is_file():
            return FileResponse(dir_index)

        # 3. Direct .html fallback (e.g., /404 -> out/404.html)
        html_file = (out_root / f"{cleaned}.html").resolve()
        if html_file.is_relative_to(out_root) and html_file.is_file():
            return FileResponse(html_file)

        # 4. Missing static asset extension -> crisp 404 (never return HTML for missing .js/.css)
        if "." in Path(cleaned).name:
            return JSONResponse(status_code=404, content={"detail": "Static asset not found"})

        # 5. Next.js exported 404.html fallback for unknown client routes
        not_found_html = out_root / "404.html"
        if not_found_html.is_file():
            return FileResponse(not_found_html, status_code=404)
        return JSONResponse(status_code=404, content={"detail": "Page not found"})


def create_app(
    settings_override: Settings | None = None,
    *,
    embedder_override: EmbedGateway | None = None,
    vector_store_override: VectorStore | None = None,
    llm_gateway_override: LLMGateway | None = None,
    reconcile_on_startup: bool = True,
    warm_embedder: bool | None = None,
    static_export_dir: Path | None = None,
) -> FastAPI:
    """Build configured FastAPI application instance."""
    settings = settings_override or get_settings()
    should_warm = (settings.environment != "test") if warm_embedder is None else warm_embedder

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncGenerator[None, None]:
        setup_logging(settings.log_level)
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        settings.vault_dir.mkdir(parents=True, exist_ok=True)
        settings.chroma_dir.mkdir(parents=True, exist_ok=True)
        load_runtime_settings(settings)

        container = build_container(
            settings,
            embedder_override=embedder_override,
            vector_store_override=vector_store_override,
            llm_gateway_override=llm_gateway_override,
        )
        await container.db.initialize()
        app_instance.state.container = container

        if should_warm and isinstance(container.embedder, SentenceTransformerEmbedAdapter):
            await container.embedder.warmup()

        if reconcile_on_startup:
            report = await container.vault_service.reconcile_index()
            logger.info(
                "app.startup.reconciled",
                registered_orphans=report.registered_orphan_files,
                reindexed=report.reindexed_notes,
                purged_chunks=report.purged_orphan_chunks,
                purged_centroids=report.purged_orphan_centroids,
            )

        logger.info(
            "app.startup",
            environment=settings.environment,
            backend_port=settings.backend_port,
            privacy_mode=settings.privacy_mode,
        )
        yield
        logger.info("app.shutdown")

    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if settings.environment == "development" else None,
        redoc_url="/redoc" if settings.environment == "development" else None,
        openapi_url="/openapi.json" if settings.environment == "development" else None,
    )

    # CORS is inner middleware; LocalhostSecurityMiddleware executes first (outermost).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-SecondBrain-Request"],
        allow_credentials=False,
    )
    app.add_middleware(LocalhostSecurityMiddleware, settings=settings)

    register_exception_handlers(app)

    app.include_router(health_router)
    app.include_router(notes_router)
    app.include_router(search_router)
    app.include_router(rag_router)
    app.include_router(settings_router)
    app.include_router(connections_router)
    app.include_router(insights_router)
    app.include_router(graph_router)
    app.include_router(evaluation_router)

    # Serve Next.js static export (`out/`) in single-port mode when present (or explicit in tests).
    resolved_export = (
        static_export_dir
        if static_export_dir is not None
        else (_DEFAULT_STATIC_EXPORT_DIR if settings.environment != "test" else None)
    )
    if resolved_export is not None:
        _register_static_export(app, resolved_export)

    return app


app = create_app()
