from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/search", tags=["Search"])


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=10, ge=1, le=50)
    tag: str | None = None
    file_type: str | None = None


@router.post("/semantic")
async def semantic_search(
    req: SearchRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    result = await container.search_service.semantic_search(
        req.query,
        top_k=req.top_k,
        tag=req.tag,
        file_type=req.file_type,
    )
    return asdict(result)


@router.post("/keyword")
async def keyword_search(
    req: SearchRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    result = await container.search_service.keyword_search(
        req.query,
        top_k=req.top_k,
        tag=req.tag,
        file_type=req.file_type,
    )
    return asdict(result)


@router.post("/compare")
async def compare_search(
    req: SearchRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    result = await container.search_service.compare_search(
        req.query,
        top_k=req.top_k,
        tag=req.tag,
        file_type=req.file_type,
    )
    return asdict(result)
