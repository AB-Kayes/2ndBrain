from __future__ import annotations

import json
import re
import statistics
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from application.connection_service import ConnectionService
from application.rag_service import RAGService
from application.search_service import SearchService
from domain.errors import NoteNotFoundError, ValidationError
from infra.database import Database

QuestionCategory = Literal["conceptual", "factual", "multi_note", "paraphrase", "out_of_vault"]
TimingOrder = Literal["manual_first", "ai_first"]
ClaimVerdict = Literal["pending", "supported", "unsupported", "uncited", "unverifiable"]

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\[\"`])")
_INLINE_CITE_RE = re.compile(r"\[(\d+)\]")


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def compute_retrieval_metrics(
    ranked_note_ids: list[str],
    expected_note_ids: set[str],
) -> dict[str, float | int | None]:
    """Compute deduplicated note-level Hit@5, Hit@10, Recall@5, Recall@10, and MRR."""
    deduped = _dedupe_preserve_order(ranked_note_ids)
    if not expected_note_ids:
        return {
            "hit_at_5": 0.0,
            "hit_at_10": 0.0,
            "recall_at_5": 0.0,
            "recall_at_10": 0.0,
            "mrr": 0.0,
            "first_relevant_rank": None,
        }

    top5 = deduped[:5]
    top10 = deduped[:10]
    hits5 = [nid for nid in top5 if nid in expected_note_ids]
    hits10 = [nid for nid in top10 if nid in expected_note_ids]

    first_rank: int | None = None
    for idx, nid in enumerate(top10, start=1):
        if nid in expected_note_ids:
            first_rank = idx
            break

    return {
        "hit_at_5": 1.0 if hits5 else 0.0,
        "hit_at_10": 1.0 if hits10 else 0.0,
        "recall_at_5": round(len(set(hits5)) / len(expected_note_ids), 4),
        "recall_at_10": round(len(set(hits10)) / len(expected_note_ids), 4),
        "mrr": round(1.0 / first_rank, 4) if first_rank is not None else 0.0,
        "first_relevant_rank": first_rank,
    }


def extract_atomic_claims(answer_text: str) -> list[dict[str, Any]]:
    """Split a RAG answer into reviewable sentence-level claims for human verification."""
    cleaned = answer_text.strip()
    if not cleaned:
        return []

    raw_segments: list[str] = []
    for line in cleaned.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        stripped = re.sub(r"^[-*+]\s+", "", stripped)
        stripped = re.sub(r"^\d+\.\s+", "", stripped)
        if stripped:
            raw_segments.extend(_SENTENCE_SPLIT_RE.split(stripped))

    claims: list[dict[str, Any]] = []
    for seg in raw_segments:
        text = seg.strip()
        if len(text) < 12:
            continue
        cites = [int(m.group(1)) for m in _INLINE_CITE_RE.finditer(text)]
        claims.append(
            {
                "id": str(uuid.uuid4())[:8],
                "text": text,
                "cited_indices": sorted(set(cites)),
                "verdict": "pending",
                "note": "",
            }
        )
    return claims


class EvaluationService:
    """Controlled Section 5 evaluation suite: Retrieval, Groundedness, Connections & Time-Saved."""

    def __init__(
        self,
        db: Database,
        search_service: SearchService,
        rag_service: RAGService,
        connection_service: ConnectionService,
    ) -> None:
        self._db = db
        self._search_service = search_service
        self._rag_service = rag_service
        self._connection_service = connection_service

    # ── 1. Pre-Locked Benchmark Questions (15–20 diverse queries) ────────────

    async def _next_balanced_timing_order(self, conn: Any) -> TimingOrder:
        """Assign balanced manual_first / ai_first crossover order to avoid ordering bias."""
        cur = await conn.execute(
            """
            SELECT assigned_timing_order, COUNT(*) AS cnt
            FROM eval_questions
            GROUP BY assigned_timing_order
            """
        )
        counts = {str(r["assigned_timing_order"]): int(r["cnt"]) for r in await cur.fetchall()}
        mf = counts.get("manual_first", 0)
        af = counts.get("ai_first", 0)
        return "manual_first" if mf <= af else "ai_first"

    async def create_question(
        self,
        *,
        question: str,
        category: QuestionCategory = "conceptual",
        expected_note_ids: list[str] | None = None,
        lock_immediately: bool = False,
        assigned_timing_order: TimingOrder | None = None,
        notes: str | None = None,
    ) -> dict[str, Any]:
        cleaned_q = question.strip()
        if not cleaned_q:
            raise ValidationError("Benchmark question text cannot be empty.")

        exp_ids = _dedupe_preserve_order(expected_note_ids or [])
        if category != "out_of_vault" and lock_immediately and not exp_ids:
            raise ValidationError(
                "In-vault questions require at least one expected ground-truth note before locking."
            )

        now = _utc_now_iso()
        qid = str(uuid.uuid4())
        locked_at = now if lock_immediately else None

        async with self._db.connection() as conn:
            order = assigned_timing_order or await self._next_balanced_timing_order(conn)
            await conn.execute(
                """
                INSERT INTO eval_questions (
                    id, question, category, expected_note_ids_json,
                    ground_truth_locked_at, assigned_timing_order, notes,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    qid,
                    cleaned_q,
                    category,
                    json.dumps(exp_ids),
                    locked_at,
                    order,
                    (notes or "").strip() or None,
                    now,
                    now,
                ),
            )
            await conn.commit()
            cur = await conn.execute("SELECT * FROM eval_questions WHERE id = ?", (qid,))
            row = await cur.fetchone()
        return await self._serialize_question(row)

    async def list_questions(self) -> list[dict[str, Any]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM eval_questions ORDER BY created_at ASC"
            )
            rows = await cur.fetchall()
            note_cur = await conn.execute(
                "SELECT id, title, relative_path FROM notes WHERE index_status != 'deleting'"
            )
            note_map = {
                str(r["id"]): {
                    "id": str(r["id"]),
                    "title": str(r["title"]),
                    "relative_path": str(r["relative_path"]),
                }
                for r in await note_cur.fetchall()
            }

        return [self._format_question_row(r, note_map) for r in rows]

    async def update_question(
        self,
        question_id: str,
        *,
        question: str | None = None,
        category: QuestionCategory | None = None,
        expected_note_ids: list[str] | None = None,
        notes: str | None = None,
    ) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute("SELECT * FROM eval_questions WHERE id = ?", (question_id,))
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Evaluation question '{question_id}' not found.")
            if row["ground_truth_locked_at"] is not None:
                raise ValidationError(
                    "Ground truth is locked for this question. Unlock explicitly only if "
                    "re-registering the benchmark before running evaluation."
                )

            next_q = question.strip() if question is not None else str(row["question"])
            if not next_q:
                raise ValidationError("Question text cannot be empty.")
            next_cat = category or str(row["category"])
            next_exp = (
                _dedupe_preserve_order(expected_note_ids)
                if expected_note_ids is not None
                else json.loads(str(row["expected_note_ids_json"] or "[]"))
            )
            next_notes = (notes.strip() or None) if notes is not None else row["notes"]
            now = _utc_now_iso()

            await conn.execute(
                """
                UPDATE eval_questions
                SET question = ?, category = ?, expected_note_ids_json = ?,
                    notes = ?, updated_at = ?
                WHERE id = ?
                """,
                (next_q, next_cat, json.dumps(next_exp), next_notes, now, question_id),
            )
            await conn.commit()
            cur2 = await conn.execute("SELECT * FROM eval_questions WHERE id = ?", (question_id,))
            updated = await cur2.fetchone()
        return await self._serialize_question(updated)

    async def lock_question(self, question_id: str) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute("SELECT * FROM eval_questions WHERE id = ?", (question_id,))
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Evaluation question '{question_id}' not found.")

            exp_ids = json.loads(str(row["expected_note_ids_json"] or "[]"))
            if str(row["category"]) != "out_of_vault" and not exp_ids:
                raise ValidationError(
                    "Assign at least one ground-truth note before locking an in-vault question."
                )
            now = _utc_now_iso()
            locked_at = row["ground_truth_locked_at"] or now
            await conn.execute(
                "UPDATE eval_questions SET ground_truth_locked_at = ?, updated_at = ? WHERE id = ?",
                (locked_at, now, question_id),
            )
            await conn.commit()
            cur2 = await conn.execute("SELECT * FROM eval_questions WHERE id = ?", (question_id,))
            updated = await cur2.fetchone()
        return await self._serialize_question(updated)

    async def lock_all_ready_questions(self) -> dict[str, int]:
        now = _utc_now_iso()
        locked_count = 0
        skipped_count = 0
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT id, category, expected_note_ids_json, ground_truth_locked_at "
                "FROM eval_questions"
            )
            for row in await cur.fetchall():
                if row["ground_truth_locked_at"] is not None:
                    continue
                exp = json.loads(str(row["expected_note_ids_json"] or "[]"))
                if str(row["category"]) == "out_of_vault" or len(exp) > 0:
                    await conn.execute(
                        "UPDATE eval_questions SET ground_truth_locked_at = ?, updated_at = ? "
                        "WHERE id = ?",
                        (now, now, str(row["id"])),
                    )
                    locked_count += 1
                else:
                    skipped_count += 1
            await conn.commit()
        return {"locked_count": locked_count, "skipped_count": skipped_count}

    async def delete_question(self, question_id: str) -> None:
        async with self._db.connection() as conn:
            cur = await conn.execute("DELETE FROM eval_questions WHERE id = ?", (question_id,))
            await conn.commit()
            if cur.rowcount == 0:
                raise NoteNotFoundError(f"Evaluation question '{question_id}' not found.")

    async def _serialize_question(self, row: Any) -> dict[str, Any]:
        async with self._db.connection() as conn:
            note_cur = await conn.execute(
                "SELECT id, title, relative_path FROM notes WHERE index_status != 'deleting'"
            )
            note_map = {
                str(r["id"]): {
                    "id": str(r["id"]),
                    "title": str(r["title"]),
                    "relative_path": str(r["relative_path"]),
                }
                for r in await note_cur.fetchall()
            }
        return self._format_question_row(row, note_map)

    @staticmethod
    def _format_question_row(
        row: Any,
        note_map: dict[str, dict[str, str]],
    ) -> dict[str, Any]:
        exp_ids: list[str] = json.loads(str(row["expected_note_ids_json"] or "[]"))
        return {
            "id": str(row["id"]),
            "question": str(row["question"]),
            "category": str(row["category"]),
            "expected_note_ids": exp_ids,
            "expected_notes": [
                note_map.get(nid, {"id": nid, "title": "(deleted note)", "relative_path": ""})
                for nid in exp_ids
            ],
            "ground_truth_locked_at": row["ground_truth_locked_at"],
            "is_locked": row["ground_truth_locked_at"] is not None,
            "assigned_timing_order": str(row["assigned_timing_order"]),
            "notes": row["notes"],
            "created_at": str(row["created_at"]),
            "updated_at": str(row["updated_at"]),
        }

    # ── 2. Deduplicated Note-Level Retrieval Benchmark (Semantic vs FTS5) ───

    async def run_retrieval_benchmark(
        self,
        *,
        locked_only: bool = True,
        question_ids: list[str] | None = None,
        top_k: int = 10,
    ) -> dict[str, Any]:
        all_questions = await self.list_questions()
        selected = [
            q
            for q in all_questions
            if q["category"] != "out_of_vault"
            and len(q["expected_note_ids"]) > 0
            and (not locked_only or q["is_locked"])
            and (not question_ids or q["id"] in set(question_ids))
        ]
        if not selected:
            raise ValidationError(
                "No eligible retrieval benchmark questions found. Create and lock at least one "
                "in-vault question with expected ground-truth notes first."
            )

        k = max(5, min(top_k, 20))
        details: list[dict[str, Any]] = []
        sem_hit5: list[float] = []
        sem_hit10: list[float] = []
        sem_rec5: list[float] = []
        sem_rec10: list[float] = []
        sem_mrr: list[float] = []
        sem_lat: list[float] = []

        kw_hit5: list[float] = []
        kw_hit10: list[float] = []
        kw_rec5: list[float] = []
        kw_rec10: list[float] = []
        kw_mrr: list[float] = []
        kw_lat: list[float] = []

        for q in selected:
            expected = set(q["expected_note_ids"])
            cmp = await self._search_service.compare_search(q["question"], top_k=k)
            sem_ids = [h.note_id for h in cmp.semantic.hits]
            kw_ids = [h.note_id for h in cmp.keyword.hits]

            sm = compute_retrieval_metrics(sem_ids, expected)
            km = compute_retrieval_metrics(kw_ids, expected)

            sem_hit5.append(float(sm["hit_at_5"] or 0.0))
            sem_hit10.append(float(sm["hit_at_10"] or 0.0))
            sem_rec5.append(float(sm["recall_at_5"] or 0.0))
            sem_rec10.append(float(sm["recall_at_10"] or 0.0))
            sem_mrr.append(float(sm["mrr"] or 0.0))
            sem_lat.append(cmp.semantic.latency_ms)

            kw_hit5.append(float(km["hit_at_5"] or 0.0))
            kw_hit10.append(float(km["hit_at_10"] or 0.0))
            kw_rec5.append(float(km["recall_at_5"] or 0.0))
            kw_rec10.append(float(km["recall_at_10"] or 0.0))
            kw_mrr.append(float(km["mrr"] or 0.0))
            kw_lat.append(cmp.keyword.latency_ms)

            details.append(
                {
                    "question_id": q["id"],
                    "question": q["question"],
                    "category": q["category"],
                    "expected_note_ids": q["expected_note_ids"],
                    "semantic": {
                        **sm,
                        "latency_ms": cmp.semantic.latency_ms,
                        "retrieved_note_ids": sem_ids,
                    },
                    "keyword": {
                        **km,
                        "latency_ms": cmp.keyword.latency_ms,
                        "retrieved_note_ids": kw_ids,
                    },
                }
            )

        def _avg(vals: list[float]) -> float:
            return round(sum(vals) / len(vals), 4) if vals else 0.0

        metrics = {
            "semantic": {
                "hit_at_5": _avg(sem_hit5),
                "hit_at_10": _avg(sem_hit10),
                "recall_at_5": _avg(sem_rec5),
                "recall_at_10": _avg(sem_rec10),
                "mrr": _avg(sem_mrr),
                "avg_latency_ms": round(_avg(sem_lat), 2),
            },
            "keyword": {
                "hit_at_5": _avg(kw_hit5),
                "hit_at_10": _avg(kw_hit10),
                "recall_at_5": _avg(kw_rec5),
                "recall_at_10": _avg(kw_rec10),
                "mrr": _avg(kw_mrr),
                "avg_latency_ms": round(_avg(kw_lat), 2),
            },
            "delta_semantic_minus_keyword": {
                "hit_at_5": round(_avg(sem_hit5) - _avg(kw_hit5), 4),
                "hit_at_10": round(_avg(sem_hit10) - _avg(kw_hit10), 4),
                "recall_at_10": round(_avg(sem_rec10) - _avg(kw_rec10), 4),
                "mrr": round(_avg(sem_mrr) - _avg(kw_mrr), 4),
            },
        }

        run_id = str(uuid.uuid4())
        now = _utc_now_iso()
        async with self._db.connection() as conn:
            await conn.execute(
                """
                INSERT INTO eval_runs (
                    id, run_type, top_k, question_count, metrics_json, details_json, created_at
                ) VALUES (?, 'retrieval', ?, ?, ?, ?, ?)
                """,
                (run_id, k, len(selected), json.dumps(metrics), json.dumps(details), now),
            )
            await conn.commit()

        return {
            "id": run_id,
            "run_type": "retrieval",
            "top_k": k,
            "question_count": len(selected),
            "metrics": metrics,
            "details": details,
            "created_at": now,
        }

    async def list_retrieval_runs(self, *, limit: int = 20) -> list[dict[str, Any]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM eval_runs ORDER BY created_at DESC LIMIT ?",
                (max(1, min(limit, 100)),),
            )
            rows = await cur.fetchall()
        return [
            {
                "id": str(r["id"]),
                "run_type": str(r["run_type"]),
                "top_k": int(r["top_k"]),
                "question_count": int(r["question_count"]),
                "metrics": json.loads(str(r["metrics_json"] or "{}")),
                "details": json.loads(str(r["details_json"] or "[]")),
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    # ── 3. Human-Authoritative Claim Verification & Groundedness ────────────

    async def run_groundedness_sample(
        self,
        *,
        eval_question_id: str | None = None,
        question: str | None = None,
        expected_refusal: bool | None = None,
        top_k: int = 6,
    ) -> dict[str, Any]:
        """Run RAG on a question and create a human-reviewable claim rubric record."""
        q_text = (question or "").strip()
        exp_refusal = bool(expected_refusal) if expected_refusal is not None else False

        if eval_question_id:
            async with self._db.connection() as conn:
                cur = await conn.execute(
                    "SELECT * FROM eval_questions WHERE id = ?", (eval_question_id,)
                )
                qrow = await cur.fetchone()
            if qrow is None:
                raise NoteNotFoundError(f"Evaluation question '{eval_question_id}' not found.")
            q_text = str(qrow["question"])
            if expected_refusal is None:
                exp_refusal = str(qrow["category"]) == "out_of_vault"

        if not q_text:
            raise ValidationError("Provide either eval_question_id or question text.")

        rag_ans = await self._rag_service.ask(q_text, top_k=top_k, save_history=False)
        claims = [] if rag_ans.refused else extract_atomic_claims(rag_ans.answer)
        citations_data = self._rag_service.serialize_answer(rag_ans)["citations"]

        rev_id = str(uuid.uuid4())
        now = _utc_now_iso()
        async with self._db.connection() as conn:
            await conn.execute(
                """
                INSERT INTO eval_groundedness_reviews (
                    id, eval_question_id, question, answer, refused, expected_refusal,
                    provider_used, model_used, citations_json, claims_json,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rev_id,
                    eval_question_id,
                    q_text,
                    rag_ans.answer,
                    1 if rag_ans.refused else 0,
                    1 if exp_refusal else 0,
                    rag_ans.provider_used,
                    rag_ans.model_used,
                    json.dumps(citations_data),
                    json.dumps(claims),
                    now,
                    now,
                ),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM eval_groundedness_reviews WHERE id = ?", (rev_id,)
            )
            row = await cur.fetchone()
        return self._format_groundedness_row(row)

    async def update_groundedness_review(
        self,
        review_id: str,
        *,
        claims: list[dict[str, Any]],
        reviewer_note: str | None = None,
    ) -> dict[str, Any]:
        valid_verdicts = {"pending", "supported", "unsupported", "uncited", "unverifiable"}
        sanitized_claims: list[dict[str, Any]] = []
        for idx, c in enumerate(claims):
            verdict = str(c.get("verdict", "pending"))
            if verdict not in valid_verdicts:
                raise ValidationError(f"Invalid claim verdict: '{verdict}'")
            sanitized_claims.append(
                {
                    "id": str(c.get("id") or f"c-{idx + 1}"),
                    "text": str(c.get("text") or "").strip(),
                    "cited_indices": [int(x) for x in (c.get("cited_indices") or [])],
                    "verdict": verdict,
                    "note": str(c.get("note") or "").strip(),
                }
            )

        now = _utc_now_iso()
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT id FROM eval_groundedness_reviews WHERE id = ?", (review_id,)
            )
            if await cur.fetchone() is None:
                raise NoteNotFoundError(f"Groundedness review '{review_id}' not found.")

            await conn.execute(
                """
                UPDATE eval_groundedness_reviews
                SET claims_json = ?, reviewer_note = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    json.dumps(sanitized_claims),
                    (reviewer_note or "").strip() or None,
                    now,
                    review_id,
                ),
            )
            await conn.commit()
            cur2 = await conn.execute(
                "SELECT * FROM eval_groundedness_reviews WHERE id = ?", (review_id,)
            )
            row = await cur2.fetchone()
        return self._format_groundedness_row(row)

    async def list_groundedness_reviews(self, *, limit: int = 50) -> list[dict[str, Any]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM eval_groundedness_reviews ORDER BY created_at DESC LIMIT ?",
                (max(1, min(limit, 200)),),
            )
            rows = await cur.fetchall()
        return [self._format_groundedness_row(r) for r in rows]

    @staticmethod
    def _format_groundedness_row(row: Any) -> dict[str, Any]:
        claims = json.loads(str(row["claims_json"] or "[]"))
        counts = {"supported": 0, "unsupported": 0, "uncited": 0, "unverifiable": 0, "pending": 0}
        for c in claims:
            v = str(c.get("verdict", "pending"))
            if v in counts:
                counts[v] += 1
        reviewed = (
            counts["supported"]
            + counts["unsupported"]
            + counts["uncited"]
            + counts["unverifiable"]
        )
        return {
            "id": str(row["id"]),
            "eval_question_id": row["eval_question_id"],
            "question": str(row["question"]),
            "answer": str(row["answer"]),
            "refused": bool(row["refused"]),
            "expected_refusal": bool(row["expected_refusal"]),
            "refusal_correct": bool(row["refused"]) == bool(row["expected_refusal"]),
            "provider_used": str(row["provider_used"]),
            "model_used": str(row["model_used"]),
            "citations": json.loads(str(row["citations_json"] or "[]")),
            "claims": claims,
            "claim_counts": counts,
            "groundedness_rate": (
                round(counts["supported"] / reviewed, 4) if reviewed > 0 else None
            ),
            "reviewer_note": row["reviewer_note"],
            "created_at": str(row["created_at"]),
            "updated_at": str(row["updated_at"]),
        }

    # ── 4. Paired Randomized Time-Saved Study ───────────────────────────────

    async def record_timing_trial(
        self,
        *,
        eval_question_id: str,
        manual_seconds: float,
        ai_seconds: float,
        order_used: TimingOrder | None = None,
        manual_found: bool = True,
        ai_found: bool = True,
        notes: str | None = None,
    ) -> dict[str, Any]:
        if manual_seconds < 0 or ai_seconds < 0:
            raise ValidationError("Timing durations must be non-negative.")

        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT id, assigned_timing_order FROM eval_questions WHERE id = ?",
                (eval_question_id,),
            )
            qrow = await cur.fetchone()
            if qrow is None:
                raise NoteNotFoundError(f"Evaluation question '{eval_question_id}' not found.")
            resolved_order = order_used or str(qrow["assigned_timing_order"])
            tid = str(uuid.uuid4())
            now = _utc_now_iso()
            await conn.execute(
                """
                INSERT INTO eval_timing_trials (
                    id, eval_question_id, order_used, manual_seconds, ai_seconds,
                    manual_found, ai_found, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tid,
                    eval_question_id,
                    resolved_order,
                    round(float(manual_seconds), 2),
                    round(float(ai_seconds), 2),
                    1 if manual_found else 0,
                    1 if ai_found else 0,
                    (notes or "").strip() or None,
                    now,
                ),
            )
            await conn.commit()

        return {
            "id": tid,
            "eval_question_id": eval_question_id,
            "order_used": resolved_order,
            "manual_seconds": round(float(manual_seconds), 2),
            "ai_seconds": round(float(ai_seconds), 2),
            "seconds_saved": round(float(manual_seconds) - float(ai_seconds), 2),
            "manual_found": manual_found,
            "ai_found": ai_found,
            "notes": (notes or "").strip() or None,
            "created_at": now,
        }

    async def list_timing_trials(self) -> list[dict[str, Any]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT t.*, q.question AS question_text
                FROM eval_timing_trials t
                JOIN eval_questions q ON q.id = t.eval_question_id
                ORDER BY t.created_at DESC
                """
            )
            rows = await cur.fetchall()
        return [
            {
                "id": str(r["id"]),
                "eval_question_id": str(r["eval_question_id"]),
                "question": str(r["question_text"]),
                "order_used": str(r["order_used"]),
                "manual_seconds": float(r["manual_seconds"]),
                "ai_seconds": float(r["ai_seconds"]),
                "seconds_saved": round(float(r["manual_seconds"]) - float(r["ai_seconds"]), 2),
                "manual_found": bool(r["manual_found"]),
                "ai_found": bool(r["ai_found"]),
                "notes": r["notes"],
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    # ── 5. Stratified Connection Rating Queue & Consolidated Summary ────────

    async def get_stratified_connection_stats(self) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT stratum, user_rating
                FROM note_connections
                """
            )
            rows = await cur.fetchall()

        strata: dict[str, list[int]] = {"high": [], "medium": [], "borderline": []}
        totals: dict[str, int] = {"high": 0, "medium": 0, "borderline": 0}
        all_ratings: list[int] = []
        for r in rows:
            st = str(r["stratum"])
            if st in totals:
                totals[st] += 1
            if r["user_rating"] is not None:
                val = int(r["user_rating"])
                all_ratings.append(val)
                if st in strata:
                    strata[st].append(val)

        by_stratum: dict[str, dict[str, Any]] = {}
        for st in ("high", "medium", "borderline"):
            vals = strata[st]
            by_stratum[st] = {
                "total_pairs": totals[st],
                "rated_count": len(vals),
                "mean_rating": round(sum(vals) / len(vals), 2) if vals else None,
                "helpful_rate": (
                    round(sum(1 for v in vals if v >= 4) / len(vals), 4) if vals else None
                ),
            }

        return {
            "total_pairs": sum(totals.values()),
            "rated_count": len(all_ratings),
            "mean_rating": round(sum(all_ratings) / len(all_ratings), 2) if all_ratings else None,
            "helpful_rate": (
                round(sum(1 for v in all_ratings if v >= 4) / len(all_ratings), 4)
                if all_ratings
                else None
            ),
            "by_stratum": by_stratum,
        }

    async def get_summary(self) -> dict[str, Any]:
        """Consolidated Section 5 evaluation scorecard across all 4 metrics."""
        questions = await self.list_questions()
        runs = await self.list_retrieval_runs(limit=10)
        reviews = await self.list_groundedness_reviews(limit=200)
        trials = await self.list_timing_trials()
        conn_stats = await self.get_stratified_connection_stats()

        # Groundedness aggregation
        claim_totals = {
            "supported": 0,
            "unsupported": 0,
            "uncited": 0,
            "unverifiable": 0,
            "pending": 0,
        }
        out_of_vault_total = 0
        out_of_vault_refused = 0
        for rev in reviews:
            for k, v in rev["claim_counts"].items():
                if k in claim_totals:
                    claim_totals[k] += int(v)
            if rev["expected_refusal"]:
                out_of_vault_total += 1
                if rev["refused"]:
                    out_of_vault_refused += 1

        reviewed_claims = (
            claim_totals["supported"]
            + claim_totals["unsupported"]
            + claim_totals["uncited"]
            + claim_totals["unverifiable"]
        )
        groundedness_summary = {
            "review_count": len(reviews),
            "reviewed_claims": reviewed_claims,
            "claim_counts": claim_totals,
            "supported_rate": (
                round(claim_totals["supported"] / reviewed_claims, 4)
                if reviewed_claims > 0
                else None
            ),
            "unsupported_rate": (
                round(claim_totals["unsupported"] / reviewed_claims, 4)
                if reviewed_claims > 0
                else None
            ),
            "uncited_rate": (
                round(claim_totals["uncited"] / reviewed_claims, 4)
                if reviewed_claims > 0
                else None
            ),
            "out_of_vault_tested": out_of_vault_total,
            "out_of_vault_refusal_rate": (
                round(out_of_vault_refused / out_of_vault_total, 4)
                if out_of_vault_total > 0
                else None
            ),
        }

        # Paired timing aggregation
        manual_secs = [t["manual_seconds"] for t in trials]
        ai_secs = [t["ai_seconds"] for t in trials]
        saved_secs = [t["seconds_saved"] for t in trials]
        mean_manual = round(sum(manual_secs) / len(manual_secs), 2) if manual_secs else None
        mean_ai = round(sum(ai_secs) / len(ai_secs), 2) if ai_secs else None
        mean_saved = round(sum(saved_secs) / len(saved_secs), 2) if saved_secs else None
        pct_saved = (
            round((mean_saved / mean_manual) * 100.0, 1)
            if (mean_manual and mean_manual > 0 and mean_saved is not None)
            else None
        )
        timing_summary = {
            "trial_count": len(trials),
            "manual_first_count": sum(1 for t in trials if t["order_used"] == "manual_first"),
            "ai_first_count": sum(1 for t in trials if t["order_used"] == "ai_first"),
            "mean_manual_seconds": mean_manual,
            "median_manual_seconds": (
                round(float(statistics.median(manual_secs)), 2) if manual_secs else None
            ),
            "mean_ai_seconds": mean_ai,
            "median_ai_seconds": (
                round(float(statistics.median(ai_secs)), 2) if ai_secs else None
            ),
            "mean_seconds_saved": mean_saved,
            "percent_time_saved": pct_saved,
        }

        return {
            "benchmark": {
                "total_questions": len(questions),
                "locked_questions": sum(1 for q in questions if q["is_locked"]),
                "in_vault_questions": sum(1 for q in questions if q["category"] != "out_of_vault"),
                "out_of_vault_questions": sum(
                    1 for q in questions if q["category"] == "out_of_vault"
                ),
                "target_range": "15-20 diverse pre-locked questions",
            },
            "latest_retrieval_run": runs[0] if runs else None,
            "groundedness": groundedness_summary,
            "connections": conn_stats,
            "timing": timing_summary,
            "generated_at": _utc_now_iso(),
        }
