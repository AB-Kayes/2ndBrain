from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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


def create_app(
    settings_override: Settings | None = None,
    *,
    embedder_override: EmbedGateway | None = None,
    vector_store_override: VectorStore | None = None,
    llm_gateway_override: LLMGateway | None = None,
    reconcile_on_startup: bool = True,
    warm_embedder: bool | None = None,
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
    return app


app = create_app()
