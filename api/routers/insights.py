from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/insights", tags=["Insights"])


class GenerateInsightsRequest(BaseModel):
    note_ids: list[str] | None = None
    cluster_label: str | None = Field(default=None, max_length=160)
    distance_threshold: float = Field(default=0.55, ge=0.05, le=0.95)
    max_clusters: int = Field(default=3, ge=1, le=8)


@router.get("")
async def list_insights(
    limit: int = Query(default=50, ge=1, le=200),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.insight_service.list_insights(limit=limit)
    return {"items": items, "total": len(items)}


@router.get("/clusters")
async def preview_clusters(
    distance_threshold: float = Query(default=0.55, ge=0.05, le=0.95),
    max_clusters: int = Query(default=8, ge=1, le=20),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    clusters = await container.insight_service.preview_clusters(
        distance_threshold=distance_threshold,
        max_clusters=max_clusters,
    )
    return {
        "distance_threshold": distance_threshold,
        "total": len(clusters),
        "clusters": clusters,
    }


@router.post("/generate")
async def generate_insights(
    payload: GenerateInsightsRequest | None = None,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    req = payload or GenerateInsightsRequest()
    generated = await container.insight_service.generate_insights(
        note_ids=req.note_ids,
        cluster_label=req.cluster_label,
        distance_threshold=req.distance_threshold,
        max_clusters=req.max_clusters,
    )
    return {"generated": generated, "count": len(generated)}


@router.delete("/{insight_id}")
async def delete_insight(
    insight_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    await container.insight_service.delete_insight(insight_id)
    return {"deleted": True, "id": insight_id}
