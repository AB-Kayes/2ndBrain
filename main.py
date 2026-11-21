from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.middleware.security import LocalhostSecurityMiddleware
from api.routers.health import router as health_router
from config.settings import Settings, get_settings
from infra.logging_config import setup_logging

logger = structlog.get_logger(__name__)


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Build configured FastAPI application instance."""
    settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
        setup_logging(settings.log_level)
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        settings.vault_dir.mkdir(parents=True, exist_ok=True)
        settings.chroma_dir.mkdir(parents=True, exist_ok=True)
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

    app.include_router(health_router)
    return app


app = create_app()
