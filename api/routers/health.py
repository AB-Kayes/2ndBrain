from __future__ import annotations

from fastapi import APIRouter

from config.settings import get_settings

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health_check() -> dict[str, str | int]:
    """Liveness and runtime port/privacy metadata."""
    settings = get_settings()
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.environment,
        "backend_port": settings.backend_port,
        "privacy_mode": settings.privacy_mode,
        "version": "0.1.0",
    }
