from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/connections", tags=["Connections"])


class ExplainConnectionRequest(BaseModel):
    force_refresh: bool = False


class RateConnectionRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    rating_note: str | None = Field(default=None, max_length=500)


@router.get("")
async def list_connections(
    threshold: float | None = Query(default=None, ge=0.0, le=1.0),
    hidden_only: bool = Query(default=False),
    tag: str | None = Query(default=None),
    stratum: Literal["high", "medium", "borderline"] | None = Query(default=None),
    limit: int = Query(default=80, ge=1, le=300),
    recompute: bool = Query(default=True),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.connection_service.discover_connections(
        threshold=threshold,
        hidden_only=hidden_only,
        tag=tag,
        stratum=stratum,
        limit=limit,
        recompute=recompute,
    )


@router.post("/{connection_id}/explain")
async def explain_connection(
    connection_id: str,
    payload: ExplainConnectionRequest | None = None,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    force = payload.force_refresh if payload is not None else False
    return await container.connection_service.explain_connection(
        connection_id,
        force_refresh=force,
    )


@router.put("/{connection_id}/rating")
async def rate_connection(
    connection_id: str,
    payload: RateConnectionRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.connection_service.rate_connection(
        connection_id,
        rating=payload.rating,
        rating_note=payload.rating_note,
    )
