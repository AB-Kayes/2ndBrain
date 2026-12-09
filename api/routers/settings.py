from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Body, Depends, Query
from pydantic import BaseModel, ConfigDict, Field

from adapters.llm.ollama_adapter import OllamaAdapter
from adapters.llm.resilient_gateway import build_adapters_from_settings
from api.dependencies import AppContainer, get_container
from config.registry import get_model_spec, list_models
from config.runtime_settings import save_runtime_settings
from config.secrets_writer import update_env_secrets
from config.settings import Settings
from domain.models import LLMMessage, LLMRequest

router = APIRouter(prefix="/api/v1/settings", tags=["Settings"])


class SecretUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    groq_api_key: str | None = Field(default=None, max_length=500)
    gemini_api_key: str | None = Field(default=None, max_length=500)


def _serialize_public_settings(settings: Settings) -> dict[str, Any]:
    """Return strictly non-secret configuration plus boolean key presence flags."""
    return {
        "privacy_mode": settings.privacy_mode,
        "allow_experimental_models": settings.allow_experimental_models,
        "primary_llm_provider": settings.primary_llm_provider,
        "fallback_llm_provider": settings.fallback_llm_provider,
        "groq_model": settings.groq_model,
        "gemini_model": settings.gemini_model,
        "ollama_base_url": settings.ollama_base_url,
        "ollama_model": settings.ollama_model,
        "embedding_model_name": settings.embedding_model_name,
        "chunk_size_chars": settings.chunk_size_chars,
        "chunk_overlap_chars": settings.chunk_overlap_chars,
        "min_rag_similarity": settings.min_rag_similarity,
        "connection_similarity_threshold": settings.connection_similarity_threshold,
        "backend_host": settings.backend_host,
        "backend_port": settings.backend_port,
        "frontend_port": settings.frontend_port,
        "environment": settings.environment,
        # Boolean status flags ONLY — raw API keys are NEVER returned!
        "groq_api_key_configured": bool(settings.groq_api_key.strip()),
        "gemini_api_key_configured": bool(settings.gemini_api_key.strip()),
        "allowed_obsidian_roots_configured": len(settings.parsed_obsidian_roots) > 0,
        "obsidian_roots_count": len(settings.parsed_obsidian_roots),
    }


@router.get("")
async def get_public_settings(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return _serialize_public_settings(container.settings)


@router.put("")
async def update_public_settings(
    payload: dict[str, Any] = Body(...),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    save_runtime_settings(container.settings, payload)
    container.refresh_llm_gateway()
    return _serialize_public_settings(container.settings)


@router.put("/secrets")
async def update_secrets(
    payload: SecretUpdateRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    updates: dict[str, str | None] = {}
    if payload.groq_api_key is not None:
        updates["GROQ_API_KEY"] = payload.groq_api_key
    if payload.gemini_api_key is not None:
        updates["GEMINI_API_KEY"] = payload.gemini_api_key

    updated_keys = update_env_secrets(
        container.settings.env_file_path,
        updates,
        update_process_env=(container.settings.environment != "test"),
    )
    if payload.groq_api_key is not None:
        container.settings.groq_api_key = payload.groq_api_key.strip()
    if payload.gemini_api_key is not None:
        container.settings.gemini_api_key = payload.gemini_api_key.strip()

    container.refresh_llm_gateway()
    return {
        "updated_keys": updated_keys,
        "groq_api_key_configured": bool(container.settings.groq_api_key.strip()),
        "gemini_api_key_configured": bool(container.settings.gemini_api_key.strip()),
    }


@router.get("/models")
async def list_registered_models(
    include_experimental: bool = Query(default=False),
    probe_live: bool = Query(default=False),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    settings = container.settings
    show_exp = include_experimental or settings.allow_experimental_models
    specs = list_models(include_experimental=show_exp)

    live_available: dict[str, list[str]] = {"groq": [], "gemini": [], "ollama": []}
    ollama_reachable = False

    if probe_live:
        ollama_adapter = OllamaAdapter(
            base_url=settings.ollama_base_url,
            default_model=settings.ollama_model,
            timeout_seconds=5.0,
        )
        ollama_models = await ollama_adapter.list_available_models()
        live_available["ollama"] = ollama_models
        ollama_reachable = len(ollama_models) > 0

        if settings.privacy_mode != "local_only":
            adapters = build_adapters_from_settings(settings)
            for prov in ("groq", "gemini"):
                adapter = adapters.get(prov)
                if adapter is not None:
                    live_available[prov] = await adapter.list_available_models()

    active_models = {
        "groq": get_model_spec("groq", settings.groq_model).to_dict(),
        "gemini": get_model_spec("gemini", settings.gemini_model).to_dict(),
        "ollama": get_model_spec("ollama", settings.ollama_model).to_dict(),
    }
    return {
        "privacy_mode": settings.privacy_mode,
        "primary_llm_provider": settings.primary_llm_provider,
        "fallback_llm_provider": settings.fallback_llm_provider,
        "allow_experimental_models": settings.allow_experimental_models,
        "active_models": active_models,
        "models": [spec.to_dict() for spec in specs],
        "probe_live": probe_live,
        "ollama_reachable": ollama_reachable if probe_live else None,
        "live_available": live_available if probe_live else None,
    }


@router.post("/test-llm")
async def test_llm_connection(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    start = time.perf_counter()
    response = await container.llm_gateway.complete(
        LLMRequest(
            messages=[
                LLMMessage(
                    role="system",
                    content="You are a connection health check. Reply concisely.",
                ),
                LLMMessage(role="user", content="Reply with exactly: OK"),
            ],
            temperature=0.0,
            max_tokens=256,
            reasoning_effort="low",
        )
    )
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    return {
        "ok": True,
        "provider_used": response.provider_used,
        "model_used": response.model_used,
        "is_local_only": response.is_local_only,
        "latency_ms": response.latency_ms or elapsed_ms,
        "reply_preview": response.content[:120],
    }
