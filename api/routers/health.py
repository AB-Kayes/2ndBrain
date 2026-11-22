from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from api.dependencies import AppContainer, get_container

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health_check(
    container: AppContainer = Depends(get_container),
) -> dict[str, str | int]:
    """Liveness and runtime port/privacy metadata."""
    settings = container.settings
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.environment,
        "backend_port": settings.backend_port,
        "privacy_mode": settings.privacy_mode,
        "version": "0.1.0",
    }


@router.get("/api/v1/stats")
async def system_stats(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    vault_stats = await container.vault_service.get_stats()
    settings = container.settings
    return {
        **vault_stats,
        "privacy_mode": settings.privacy_mode,
        "backend_port": settings.backend_port,
        "obsidian_roots_configured": len(settings.parsed_obsidian_roots) > 0,
    }
