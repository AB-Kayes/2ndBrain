from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/graph", tags=["Graph"])


@router.get("")
async def get_knowledge_graph(
    semantic_threshold: float | None = Query(default=None, ge=0.0, le=1.0),
    include_semantic: bool = Query(default=True),
    include_wikilinks: bool = Query(default=True),
    tag: str | None = Query(default=None),
    max_semantic_edges_per_node: int = Query(default=4, ge=1, le=15),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.graph_service.build_graph(
        semantic_threshold=semantic_threshold,
        include_semantic=include_semantic,
        include_wikilinks=include_wikilinks,
        tag=tag,
        max_semantic_edges_per_node=max_semantic_edges_per_node,
    )
