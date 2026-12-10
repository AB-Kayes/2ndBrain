from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any

import structlog

from application.search_service import _FTS_STOPWORDS, _TOKEN_RE, build_safe_fts_query
from config.settings import Settings
from domain.errors import (
    LLMProviderError,
    LocalPrivateModeError,
    NoteNotFoundError,
    StreamInterruptedError,
    ValidationError,
)
from domain.models import CitationItem, LLMMessage, LLMRequest, RAGAnswer, VectorChunkHit
from infra.database import Database
from ports.embed_gateway import EmbedGateway
from ports.llm_gateway import LLMGateway
from ports.vector_store import VectorStore

logger = structlog.get_logger(__name__)

_CITATION_RE = re.compile(r"\[(\d+)\]")
_REFUSAL_PHRASES: tuple[str, ...] = (
    "could not find enough information in your notes",
    "not enough information in your notes",
    "not mentioned in your notes",
    "do not contain information",
    "don't contain information",
    "no relevant information in your notes",
)

_RAG_SYSTEM_PROMPT = """You are AI Second Brain, a strictly grounded personal knowledge assistant.

RULES (MUST FOLLOW WITHOUT EXCEPTION):
1. Answer ONLY using facts explicitly stated in the numbered NOTE EXCERPTS provided below.
2. Attach inline numeric citations like [1] or [1][2] to EVERY factual sentence from an excerpt.
3. NEVER invent facts, extrapolate from outside world knowledge, or present unsupported claims.
4. If the provided note excerpts lack enough evidence to answer the question, respond ONLY with:
   "I could not find enough information in your notes to answer this question."
5. Keep your answer clear, structured, and concise."""


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _extract_cited_indices(answer_text: str, max_index: int) -> list[int]:
    found: list[int] = []
    seen: set[int] = set()
    for match in _CITATION_RE.finditer(answer_text):
        idx = int(match.group(1))
        if 1 <= idx <= max_index and idx not in seen:
            seen.add(idx)
            found.append(idx)
    return found


def _looks_like_model_refusal(answer_text: str, cited_indices: list[int]) -> bool:
    if cited_indices:
        return False
    lowered = answer_text.lower()
    return any(phrase in lowered for phrase in _REFUSAL_PHRASES)


class RAGService:
    """Grounded Retrieval-Augmented Generation over active indexed_hash note chunks."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        embedder: EmbedGateway,
        vector_store: VectorStore,
        llm_gateway: LLMGateway,
    ) -> None:
        self._settings = settings
        self._db = db
        self._embedder = embedder
        self._vector_store = vector_store
        self._llm_gateway = llm_gateway

    def set_llm_gateway(self, llm_gateway: LLMGateway) -> None:
        self._llm_gateway = llm_gateway

    async def _fts_keyword_rescue_hits(
        self,
        question: str,
        *,
        allowed_note_ids: set[str] | None = None,
        norm_tag: str | None = None,
        limit: int = 8,
    ) -> list[VectorChunkHit]:
        """Find active indexed chunks matching exact FTS5 keywords (rescues proper nouns/IDs)."""
        fts_query = build_safe_fts_query(question)
        if not fts_query:
            return []

        raw_tokens = [tok.lower() for tok in _TOKEN_RE.findall(question) if tok]
        terms = [t for t in raw_tokens if t not in _FTS_STOPWORDS and len(t) > 1] or raw_tokens
        if not terms:
            return []

        where_parts = [
            "notes_fts MATCH ?",
            "n.indexed_hash IS NOT NULL",
            "n.index_status != 'deleting'",
        ]
        params: list[Any] = [fts_query]

        if allowed_note_ids is not None:
            if not allowed_note_ids:
                return []
            ph = ",".join("?" for _ in allowed_note_ids)
            where_parts.append(f"n.id IN ({ph})")
            params.extend(sorted(allowed_note_ids))

        if norm_tag:
            where_parts.append(
                "EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = n.id AND nt.tag = ?)"
            )
            params.append(norm_tag)

        params.append(limit)
        sql = f"""
            SELECT n.id AS note_id, n.indexed_hash AS indexed_hash
            FROM notes_fts
            JOIN notes n ON n.id = notes_fts.note_id
            WHERE {' AND '.join(where_parts)}
            ORDER BY bm25(notes_fts)
            LIMIT ?
        """

        async with self._db.connection() as conn:
            cur = await conn.execute(sql, params)
            matched_notes = await cur.fetchall()
            if not matched_notes:
                return []

            rescue_hits: list[VectorChunkHit] = []
            floor_score = max(float(self._settings.min_rag_similarity) + 0.10, 0.35)
            for nrow in matched_notes:
                nid = str(nrow["note_id"])
                ihash = str(nrow["indexed_hash"])
                ccur = await conn.execute(
                    """
                    SELECT chunk_id, chunk_index, heading_path, page_number, text
                    FROM note_chunks_meta
                    WHERE note_id = ? AND content_hash = ?
                    ORDER BY chunk_index ASC
                    """,
                    (nid, ihash),
                )
                for crow in await ccur.fetchall():
                    chunk_text = str(crow["text"])
                    lowered = chunk_text.lower()
                    matched_count = sum(1 for t in terms if t in lowered)
                    if matched_count == 0:
                        continue
                    coverage = matched_count / len(terms)
                    hybrid_score = round(min(0.85, floor_score * (0.65 + 0.35 * coverage)), 4)
                    rescue_hits.append(
                        VectorChunkHit(
                            chunk_id=str(crow["chunk_id"]),
                            note_id=nid,
                            content_hash=ihash,
                            chunk_index=int(crow["chunk_index"]),
                            score=hybrid_score,
                            text=chunk_text,
                            heading_path=str(crow["heading_path"] or ""),
                            page_number=crow["page_number"],
                        )
                    )
            return rescue_hits

    async def retrieve_context(
        self,
        question: str,
        *,
        top_k: int = 6,
        tag: str | None = None,
        note_ids: list[str] | None = None,
    ) -> tuple[list[CitationItem], float]:
        """Retrieve top-k deduplicated chunks via hybrid semantic + FTS5 keyword matching."""
        start = time.perf_counter()
        cleaned = question.strip()
        if not cleaned:
            raise ValidationError("Question must not be empty.")

        norm_tag = tag.strip().lstrip("#").lower() if tag else None
        allowed_note_ids = set(note_ids) if note_ids else None

        query_vec = (await self._embedder.embed_texts([cleaned]))[0]
        candidate_k = max(24, top_k * 4)
        semantic_hits = await self._vector_store.query_chunks(query_vec, top_k=candidate_k)
        fts_hits = await self._fts_keyword_rescue_hits(
            cleaned,
            allowed_note_ids=allowed_note_ids,
            norm_tag=norm_tag,
        )

        # Merge semantic and FTS5 hits, keeping the higher score per chunk_id
        merged_by_chunk: dict[str, VectorChunkHit] = {}
        for h in semantic_hits:
            merged_by_chunk[h.chunk_id] = h
        for fh in fts_hits:
            existing = merged_by_chunk.get(fh.chunk_id)
            if existing is None or fh.score > existing.score:
                merged_by_chunk[fh.chunk_id] = fh

        raw_hits = list(merged_by_chunk.values())
        if not raw_hits:
            return [], round((time.perf_counter() - start) * 1000, 2)

        candidate_note_ids = list({h.note_id for h in raw_hits if h.note_id})
        if not candidate_note_ids:
            return [], round((time.perf_counter() - start) * 1000, 2)

        placeholders = ",".join("?" for _ in candidate_note_ids)
        async with self._db.connection() as conn:
            cur = await conn.execute(
                f"""
                SELECT id, title, relative_path, indexed_hash, index_status
                FROM notes
                WHERE id IN ({placeholders})
                """,
                candidate_note_ids,
            )
            note_rows = {str(r["id"]): r for r in await cur.fetchall()}

            tags_map: dict[str, set[str]] = {}
            if norm_tag:
                tcur = await conn.execute(
                    f"SELECT note_id, tag FROM note_tags WHERE note_id IN ({placeholders})",
                    candidate_note_ids,
                )
                for tr in await tcur.fetchall():
                    tags_map.setdefault(str(tr["note_id"]), set()).add(str(tr["tag"]))

        max_chunks_per_note = top_k if (allowed_note_ids and len(allowed_note_ids) == 1) else 2

        per_note_counts: dict[str, int] = {}
        seen_chunk_ids: set[str] = set()
        selected: list[CitationItem] = []

        for hit in sorted(raw_hits, key=lambda h: h.score, reverse=True):
            if hit.chunk_id in seen_chunk_ids:
                continue
            row = note_rows.get(hit.note_id)
            if row is None or str(row["index_status"]) == "deleting":
                continue
            # Active indexed_hash check prevents stale or duplicate transitional chunks!
            if not row["indexed_hash"] or hit.content_hash != str(row["indexed_hash"]):
                continue
            if allowed_note_ids is not None and hit.note_id not in allowed_note_ids:
                continue
            if norm_tag and norm_tag not in tags_map.get(hit.note_id, set()):
                continue

            count_for_note = per_note_counts.get(hit.note_id, 0)
            if count_for_note >= max_chunks_per_note:
                continue

            per_note_counts[hit.note_id] = count_for_note + 1
            seen_chunk_ids.add(hit.chunk_id)
            selected.append(
                CitationItem(
                    index=len(selected) + 1,
                    note_id=hit.note_id,
                    title=str(row["title"]),
                    relative_path=str(row["relative_path"]),
                    chunk_id=hit.chunk_id,
                    chunk_index=int(hit.chunk_index),
                    heading_path=hit.heading_path,
                    page_number=hit.page_number,
                    score=round(float(hit.score), 4),
                    snippet=hit.text.strip(),
                )
            )
            if len(selected) >= top_k:
                break

        retrieval_ms = round((time.perf_counter() - start) * 1000, 2)
        return selected, retrieval_ms

    def _check_refusal_gate(self, citations: list[CitationItem]) -> str | None:
        threshold = float(self._settings.min_rag_similarity)
        if not citations:
            return (
                "No indexed note passages matched your question. "
                "Import notes or rephrase your query."
            )
        top_score = max(c.score for c in citations)
        if top_score < threshold:
            return (
                f"Highest note similarity ({top_score:.3f}) is below the grounding threshold "
                f"({threshold:.2f}). Refusing to answer without reliable vault evidence."
            )
        return None

    @staticmethod
    def _build_llm_request(
        question: str,
        citations: list[CitationItem],
        *,
        max_tokens: int = 2048,
        conversation_turns: list[tuple[str, str]] | None = None,
    ) -> LLMRequest:
        context_blocks: list[str] = []
        for c in citations:
            location_parts = [c.relative_path]
            if c.heading_path:
                location_parts.append(c.heading_path)
            if c.page_number is not None:
                location_parts.append(f"Page {c.page_number}")
            header = f"[{c.index}] {c.title} ({' · '.join(location_parts)})"
            context_blocks.append(f"{header}\n{c.snippet}")

        context_text = "\n\n---\n\n".join(context_blocks)
        user_prompt = (
            f"NOTE EXCERPTS:\n\n{context_text}\n\n"
            f"QUESTION:\n{question.strip()}\n\n"
            "Provide a grounded answer with inline [N] citations."
        )
        messages: list[LLMMessage] = [LLMMessage(role="system", content=_RAG_SYSTEM_PROMPT)]
        for prev_q, prev_a in conversation_turns or []:
            messages.append(LLMMessage(role="user", content=prev_q))
            messages.append(LLMMessage(role="assistant", content=prev_a[:1200]))
        messages.append(LLMMessage(role="user", content=user_prompt))
        return LLMRequest(
            messages=messages,
            temperature=0.2,
            max_tokens=max_tokens,
        )

    async def _load_session_turns(
        self, session_id: str | None, *, limit: int = 6
    ) -> list[tuple[str, str]]:
        cleaned = (session_id or "").strip()
        if not cleaned:
            return []
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT question, answer
                FROM qa_history
                WHERE session_id = ? AND refused = 0
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (cleaned, limit),
            )
            rows = await cur.fetchall()
        return [(str(r["question"]), str(r["answer"])) for r in reversed(rows)]

    @staticmethod
    def _retrieval_query_with_context(
        question: str, turns: list[tuple[str, str]]
    ) -> str:
        stripped = question.strip()
        if turns and len(stripped.split()) < 8:
            return f"{turns[-1][0]} {stripped}"
        return stripped

    async def _persist_history(self, answer: RAGAnswer) -> str:
        item_id = answer.question_id or str(uuid.uuid4())
        citations_payload = [asdict(c) for c in answer.citations]
        async with self._db.connection() as conn:
            await conn.execute(
                """
                INSERT INTO qa_history (
                    id, session_id, question, answer, citations_json, cited_indices_json,
                    grounded, refused, refusal_reason, provider_used, model_used,
                    is_local_only, latency_ms, retrieval_latency_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item_id,
                    answer.session_id,
                    answer.question,
                    answer.answer,
                    json.dumps(citations_payload),
                    json.dumps(answer.cited_indices),
                    1 if answer.grounded else 0,
                    1 if answer.refused else 0,
                    answer.refusal_reason,
                    answer.provider_used,
                    answer.model_used,
                    1 if answer.is_local_only else 0,
                    answer.latency_ms,
                    answer.retrieval_latency_ms,
                    answer.created_at,
                ),
            )
            await conn.commit()
        return item_id

    async def ask(
        self,
        question: str,
        *,
        top_k: int = 6,
        tag: str | None = None,
        note_ids: list[str] | None = None,
        save_history: bool = True,
        session_id: str | None = None,
    ) -> RAGAnswer:
        total_start = time.perf_counter()
        clean_session = (session_id or "").strip() or None
        turns = await self._load_session_turns(clean_session)
        retrieval_query = self._retrieval_query_with_context(question, turns)
        citations, retrieval_ms = await self.retrieve_context(
            retrieval_query,
            top_k=top_k,
            tag=tag,
            note_ids=note_ids,
        )
        refusal_reason = self._check_refusal_gate(citations)
        now = _utc_now_iso()

        if refusal_reason is not None:
            result = RAGAnswer(
                question_id=str(uuid.uuid4()) if save_history else None,
                question=question.strip(),
                answer=(
                    "I could not find enough information in your notes to answer this question. "
                    f"{refusal_reason}"
                ),
                grounded=False,
                refused=True,
                refusal_reason=refusal_reason,
                citations=[],
                cited_indices=[],
                provider_used="none",
                model_used="grounding_gate",
                is_local_only=True,
                latency_ms=round((time.perf_counter() - total_start) * 1000, 2),
                retrieval_latency_ms=retrieval_ms,
                created_at=now,
                session_id=clean_session,
            )
            if save_history:
                await self._persist_history(result)
            return result

        # Filter out low-relevance tail chunks below half threshold while keeping at least top 1
        min_keep = max(0.0, float(self._settings.min_rag_similarity) * 0.75)
        kept_citations = [c for c in citations if c.score >= min_keep] or citations[:1]
        for idx, item in enumerate(kept_citations, start=1):
            item.index = idx

        llm_req = self._build_llm_request(
            question, kept_citations, conversation_turns=turns
        )
        llm_resp = await self._llm_gateway.complete(llm_req)

        cited_indices = _extract_cited_indices(llm_resp.content, len(kept_citations))
        model_refused = _looks_like_model_refusal(llm_resp.content, cited_indices)
        total_ms = round((time.perf_counter() - total_start) * 1000, 2)

        result = RAGAnswer(
            question_id=str(uuid.uuid4()) if save_history else None,
            question=question.strip(),
            answer=llm_resp.content,
            grounded=not model_refused and len(cited_indices) > 0,
            refused=model_refused,
            refusal_reason=(
                "Retrieved note excerpts did not contain sufficient evidence."
                if model_refused
                else None
            ),
            citations=kept_citations,
            cited_indices=cited_indices,
            provider_used=llm_resp.provider_used,
            model_used=llm_resp.model_used,
            is_local_only=llm_resp.is_local_only,
            latency_ms=total_ms,
            retrieval_latency_ms=retrieval_ms,
            created_at=now,
            session_id=clean_session,
        )
        if save_history:
            await self._persist_history(result)
        return result

    async def ask_stream(
        self,
        question: str,
        *,
        top_k: int = 6,
        tag: str | None = None,
        note_ids: list[str] | None = None,
        save_history: bool = True,
        session_id: str | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Yield structured SSE events: citations -> token* -> done (or error)."""
        total_start = time.perf_counter()
        clean_session = (session_id or "").strip() or None
        turns = await self._load_session_turns(clean_session)
        retrieval_query = self._retrieval_query_with_context(question, turns)
        citations, retrieval_ms = await self.retrieve_context(
            retrieval_query,
            top_k=top_k,
            tag=tag,
            note_ids=note_ids,
        )
        refusal_reason = self._check_refusal_gate(citations)
        now = _utc_now_iso()

        if refusal_reason is not None:
            refusal_text = (
                "I could not find enough information in your notes to answer this question. "
                f"{refusal_reason}"
            )
            result = RAGAnswer(
                question_id=str(uuid.uuid4()) if save_history else None,
                question=question.strip(),
                answer=refusal_text,
                grounded=False,
                refused=True,
                refusal_reason=refusal_reason,
                citations=[],
                cited_indices=[],
                provider_used="none",
                model_used="grounding_gate",
                is_local_only=True,
                latency_ms=round((time.perf_counter() - total_start) * 1000, 2),
                retrieval_latency_ms=retrieval_ms,
                created_at=now,
                session_id=clean_session,
            )
            if save_history:
                await self._persist_history(result)
            yield {
                "event": "citations",
                "data": {
                    "citations": [],
                    "retrieval_latency_ms": retrieval_ms,
                    "refused": True,
                    "refusal_reason": refusal_reason,
                },
            }
            yield {"event": "done", "data": self.serialize_answer(result)}
            return

        min_keep = max(0.0, float(self._settings.min_rag_similarity) * 0.75)
        kept_citations = [c for c in citations if c.score >= min_keep] or citations[:1]
        for idx, item in enumerate(kept_citations, start=1):
            item.index = idx

        yield {
            "event": "citations",
            "data": {
                "citations": [asdict(c) for c in kept_citations],
                "retrieval_latency_ms": retrieval_ms,
                "refused": False,
                "refusal_reason": None,
            },
        }

        llm_req = self._build_llm_request(
            question, kept_citations, conversation_turns=turns
        )
        parts: list[str] = []
        provider_used = ""
        model_used = ""
        is_local_only = False

        try:
            async for chunk in self._llm_gateway.stream(llm_req):
                if chunk.provider_used:
                    provider_used = chunk.provider_used
                if chunk.model_used:
                    model_used = chunk.model_used
                is_local_only = chunk.is_local_only
                if chunk.delta:
                    parts.append(chunk.delta)
                    yield {
                        "event": "token",
                        "data": {
                            "delta": chunk.delta,
                            "provider_used": provider_used,
                            "model_used": model_used,
                            "is_local_only": is_local_only,
                        },
                    }
        except StreamInterruptedError as exc:
            yield {
                "event": "error",
                "data": {
                    "code": "stream_interrupted",
                    "detail": exc.message,
                    "provider_used": exc.provider,
                    "model_used": exc.model,
                    "partial_answer": "".join(parts),
                },
            }
            return
        except LocalPrivateModeError as exc:
            yield {
                "event": "error",
                "data": {
                    "code": "local_private_unavailable",
                    "detail": exc.message,
                },
            }
            return
        except LLMProviderError as exc:
            yield {
                "event": "error",
                "data": {
                    "code": "llm_error",
                    "detail": exc.message,
                },
            }
            return
        except Exception as exc:
            logger.exception("rag.stream_unexpected_error", error=str(exc))
            yield {
                "event": "error",
                "data": {
                    "code": "llm_error",
                    "detail": f"Unexpected streaming failure: {exc}",
                    "partial_answer": "".join(parts),
                },
            }
            return

        full_answer = "".join(parts).strip()
        if not full_answer:
            yield {
                "event": "error",
                "data": {
                    "code": "llm_error",
                    "detail": (
                        "The active LLM returned an empty response. "
                        "Please retry or switch models in Settings."
                    ),
                },
            }
            return
        cited_indices = _extract_cited_indices(full_answer, len(kept_citations))
        model_refused = _looks_like_model_refusal(full_answer, cited_indices)
        total_ms = round((time.perf_counter() - total_start) * 1000, 2)

        result = RAGAnswer(
            question_id=str(uuid.uuid4()) if save_history else None,
            question=question.strip(),
            answer=full_answer,
            grounded=not model_refused and len(cited_indices) > 0,
            refused=model_refused,
            refusal_reason=(
                "Retrieved note excerpts did not contain sufficient evidence."
                if model_refused
                else None
            ),
            citations=kept_citations,
            cited_indices=cited_indices,
            provider_used=provider_used or self._llm_gateway.provider_name,
            model_used=model_used or "unknown",
            is_local_only=is_local_only,
            latency_ms=total_ms,
            retrieval_latency_ms=retrieval_ms,
            created_at=now,
            session_id=clean_session,
        )
        if save_history:
            await self._persist_history(result)

        yield {"event": "done", "data": self.serialize_answer(result)}

    async def list_history(self, *, limit: int = 30) -> list[dict[str, Any]]:
        safe_limit = max(1, min(limit, 200))
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT
                    id, session_id, question, answer, citations_json, cited_indices_json,
                    grounded, refused, refusal_reason, provider_used, model_used,
                    is_local_only, latency_ms, retrieval_latency_ms, created_at
                FROM qa_history
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (safe_limit,),
            )
            rows = await cur.fetchall()

        items: list[dict[str, Any]] = []
        for r in rows:
            items.append(
                {
                    "question_id": str(r["id"]),
                    "session_id": r["session_id"],
                    "question": str(r["question"]),
                    "answer": str(r["answer"]),
                    "citations": json.loads(str(r["citations_json"] or "[]")),
                    "cited_indices": json.loads(str(r["cited_indices_json"] or "[]")),
                    "grounded": bool(r["grounded"]),
                    "refused": bool(r["refused"]),
                    "refusal_reason": r["refusal_reason"],
                    "provider_used": str(r["provider_used"]),
                    "model_used": str(r["model_used"]),
                    "is_local_only": bool(r["is_local_only"]),
                    "latency_ms": float(r["latency_ms"]),
                    "retrieval_latency_ms": float(r["retrieval_latency_ms"]),
                    "created_at": str(r["created_at"]),
                }
            )
        return items

    async def delete_history_item(self, item_id: str) -> None:
        async with self._db.connection() as conn:
            cur = await conn.execute("DELETE FROM qa_history WHERE id = ?", (item_id,))
            await conn.commit()
            if cur.rowcount == 0:
                raise NoteNotFoundError(f"Q&A history item '{item_id}' not found.")

    async def delete_session(self, session_id: str) -> int:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "DELETE FROM qa_history WHERE session_id = ?", (session_id,)
            )
            await conn.commit()
            return int(cur.rowcount or 0)

    async def clear_history(self) -> int:
        async with self._db.connection() as conn:
            cur = await conn.execute("DELETE FROM qa_history")
            await conn.commit()
            return int(cur.rowcount or 0)

    @staticmethod
    def serialize_answer(answer: RAGAnswer) -> dict[str, Any]:
        return {
            "question_id": answer.question_id,
            "question": answer.question,
            "answer": answer.answer,
            "grounded": answer.grounded,
            "refused": answer.refused,
            "refusal_reason": answer.refusal_reason,
            "citations": [asdict(c) for c in answer.citations],
            "cited_indices": answer.cited_indices,
            "provider_used": answer.provider_used,
            "model_used": answer.model_used,
            "is_local_only": answer.is_local_only,
            "latency_ms": answer.latency_ms,
            "retrieval_latency_ms": answer.retrieval_latency_ms,
            "created_at": answer.created_at,
            "session_id": answer.session_id,
        }
