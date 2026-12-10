from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container
from domain.errors import SecondBrainError

router = APIRouter(prefix="/api/v1/rag", tags=["RAG"])


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    top_k: int = Field(default=6, ge=1, le=20)
    tag: str | None = Field(default=None, max_length=120)
    note_ids: list[str] | None = None
    save_history: bool = True
    session_id: str | None = Field(default=None, max_length=120)


@router.post("/ask")
async def ask_question(
    payload: AskRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    answer = await container.rag_service.ask(
        payload.question,
        top_k=payload.top_k,
        tag=payload.tag,
        note_ids=payload.note_ids,
        save_history=payload.save_history,
        session_id=payload.session_id,
    )
    return container.rag_service.serialize_answer(answer)


@router.post("/ask/stream")
async def ask_question_stream(
    payload: AskRequest,
    container: AppContainer = Depends(get_container),
) -> StreamingResponse:
    async def event_stream() -> AsyncIterator[str]:
        try:
            async for evt in container.rag_service.ask_stream(
                payload.question,
                top_k=payload.top_k,
                tag=payload.tag,
                note_ids=payload.note_ids,
                save_history=payload.save_history,
                session_id=payload.session_id,
            ):
                event_name = evt["event"]
                data_json = json.dumps(evt["data"], ensure_ascii=False)
                yield f"event: {event_name}\ndata: {data_json}\n\n"
        except SecondBrainError as exc:
            err_json = json.dumps(
                {"code": "llm_error", "detail": exc.message}, ensure_ascii=False
            )
            yield f"event: error\ndata: {err_json}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/history")
async def list_rag_history(
    limit: int = Query(default=30, ge=1, le=200),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.rag_service.list_history(limit=limit)
    return {"items": items, "total": len(items)}


@router.delete("/history/{item_id}")
async def delete_rag_history_item(
    item_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    await container.rag_service.delete_history_item(item_id)
    return {"deleted": True, "question_id": item_id}


@router.delete("/sessions/{session_id}")
async def delete_rag_session(
    session_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    removed = await container.rag_service.delete_session(session_id)
    return {"deleted": True, "session_id": session_id, "deleted_count": removed}


@router.delete("/history")
async def clear_rag_history(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    removed = await container.rag_service.clear_history()
    return {"cleared": True, "deleted_count": removed}
