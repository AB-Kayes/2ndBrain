from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/eval", tags=["Evaluation"])

CategoryLiteral = Literal["conceptual", "factual", "multi_note", "paraphrase", "out_of_vault"]
OrderLiteral = Literal["manual_first", "ai_first"]


class CreateEvalQuestionRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1000)
    category: CategoryLiteral = "conceptual"
    expected_note_ids: list[str] = Field(default_factory=list)
    lock_immediately: bool = False
    assigned_timing_order: OrderLiteral | None = None
    notes: str | None = Field(default=None, max_length=500)


class UpdateEvalQuestionRequest(BaseModel):
    question: str | None = Field(default=None, min_length=3, max_length=1000)
    category: CategoryLiteral | None = None
    expected_note_ids: list[str] | None = None
    notes: str | None = Field(default=None, max_length=500)


class RunRetrievalBenchmarkRequest(BaseModel):
    locked_only: bool = True
    question_ids: list[str] | None = None
    top_k: int = Field(default=10, ge=5, le=20)


class RunGroundednessSampleRequest(BaseModel):
    eval_question_id: str | None = None
    question: str | None = Field(default=None, max_length=1000)
    expected_refusal: bool | None = None
    top_k: int = Field(default=6, ge=1, le=20)


class UpdateGroundednessReviewRequest(BaseModel):
    claims: list[dict[str, Any]]
    reviewer_note: str | None = Field(default=None, max_length=1000)


class RecordTimingTrialRequest(BaseModel):
    eval_question_id: str
    manual_seconds: float = Field(..., ge=0.0, le=7200.0)
    ai_seconds: float = Field(..., ge=0.0, le=7200.0)
    order_used: OrderLiteral | None = None
    manual_found: bool = True
    ai_found: bool = True
    notes: str | None = Field(default=None, max_length=500)


@router.get("/summary")
async def get_eval_summary(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.get_summary()


@router.get("/questions")
async def list_eval_questions(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.evaluation_service.list_questions()
    return {"items": items, "total": len(items)}


@router.post("/questions")
async def create_eval_question(
    payload: CreateEvalQuestionRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.create_question(
        question=payload.question,
        category=payload.category,
        expected_note_ids=payload.expected_note_ids,
        lock_immediately=payload.lock_immediately,
        assigned_timing_order=payload.assigned_timing_order,
        notes=payload.notes,
    )


@router.put("/questions/{question_id}")
async def update_eval_question(
    question_id: str,
    payload: UpdateEvalQuestionRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.update_question(
        question_id,
        question=payload.question,
        category=payload.category,
        expected_note_ids=payload.expected_note_ids,
        notes=payload.notes,
    )


@router.post("/questions/{question_id}/lock")
async def lock_eval_question(
    question_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.lock_question(question_id)


@router.post("/questions/lock-all")
async def lock_all_eval_questions(
    container: AppContainer = Depends(get_container),
) -> dict[str, int]:
    return await container.evaluation_service.lock_all_ready_questions()


@router.delete("/questions/{question_id}")
async def delete_eval_question(
    question_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    await container.evaluation_service.delete_question(question_id)
    return {"deleted": True, "id": question_id}


@router.post("/retrieval/run")
async def run_retrieval_benchmark(
    payload: RunRetrievalBenchmarkRequest | None = None,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    req = payload or RunRetrievalBenchmarkRequest()
    return await container.evaluation_service.run_retrieval_benchmark(
        locked_only=req.locked_only,
        question_ids=req.question_ids,
        top_k=req.top_k,
    )


@router.get("/retrieval/runs")
async def list_retrieval_runs(
    limit: int = Query(default=20, ge=1, le=100),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.evaluation_service.list_retrieval_runs(limit=limit)
    return {"items": items, "total": len(items)}


@router.get("/groundedness")
async def list_groundedness_reviews(
    limit: int = Query(default=50, ge=1, le=200),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.evaluation_service.list_groundedness_reviews(limit=limit)
    return {"items": items, "total": len(items)}


@router.post("/groundedness/run")
async def run_groundedness_sample(
    payload: RunGroundednessSampleRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.run_groundedness_sample(
        eval_question_id=payload.eval_question_id,
        question=payload.question,
        expected_refusal=payload.expected_refusal,
        top_k=payload.top_k,
    )


@router.put("/groundedness/{review_id}")
async def update_groundedness_review(
    review_id: str,
    payload: UpdateGroundednessReviewRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.update_groundedness_review(
        review_id,
        claims=payload.claims,
        reviewer_note=payload.reviewer_note,
    )


@router.get("/timing")
async def list_timing_trials(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    items = await container.evaluation_service.list_timing_trials()
    return {"items": items, "total": len(items)}


@router.post("/timing")
async def record_timing_trial(
    payload: RecordTimingTrialRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.evaluation_service.record_timing_trial(
        eval_question_id=payload.eval_question_id,
        manual_seconds=payload.manual_seconds,
        ai_seconds=payload.ai_seconds,
        order_used=payload.order_used,
        manual_found=payload.manual_found,
        ai_found=payload.ai_found,
        notes=payload.notes,
    )
