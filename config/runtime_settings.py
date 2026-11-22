from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import structlog

from config.settings import Settings
from domain.errors import ValidationError

logger = structlog.get_logger(__name__)

# Strict allowlist of non-secret runtime preferences persisted in data/settings.json.
# API keys and credentials are NEVER permitted in this file.
MUTABLE_NON_SECRET_FIELDS: frozenset[str] = frozenset(
    {
        "privacy_mode",
        "allow_experimental_models",
        "primary_llm_provider",
        "fallback_llm_provider",
        "groq_model",
        "gemini_model",
        "ollama_base_url",
        "ollama_model",
        "chunk_size_chars",
        "chunk_overlap_chars",
        "min_rag_similarity",
        "connection_similarity_threshold",
    }
)

_FORBIDDEN_SECRET_FRAGMENTS: tuple[str, ...] = (
    "api_key",
    "secret",
    "token",
    "password",
    "authorization",
)


def _assert_no_secrets(payload: dict[str, Any]) -> None:
    for key in payload:
        lowered = key.lower()
        if any(frag in lowered for frag in _FORBIDDEN_SECRET_FRAGMENTS):
            raise ValidationError(
                f"Secret field '{key}' cannot be stored in settings.json; "
                "use PUT /api/v1/settings/secrets instead."
            )
        if key not in MUTABLE_NON_SECRET_FIELDS:
            raise ValidationError(f"Unsupported runtime setting field: '{key}'")


def load_runtime_settings(settings: Settings) -> dict[str, Any]:
    """Load non-secret runtime overrides from settings.json and apply them to settings."""
    path: Path = settings.runtime_settings_path
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning("runtime_settings.load_failed", path=str(path), error=str(exc))
        return {}
    if not isinstance(raw, dict):
        return {}

    applied: dict[str, Any] = {}
    for key, value in raw.items():
        if key not in MUTABLE_NON_SECRET_FIELDS:
            continue
        if any(frag in key.lower() for frag in _FORBIDDEN_SECRET_FRAGMENTS):
            continue
        try:
            setattr(settings, key, value)
            applied[key] = value
        except Exception as exc:
            logger.warning("runtime_settings.apply_ignored", field=key, error=str(exc))
    return applied


def save_runtime_settings(settings: Settings, updates: dict[str, Any]) -> dict[str, Any]:
    """Validate non-secret updates, apply them in-memory, and persist atomically to JSON."""
    _assert_no_secrets(updates)

    # Validate field constraints by creating a validated Settings copy
    current_data = settings.model_dump()
    merged = {**current_data, **updates}
    try:
        validated = Settings.model_validate(merged)
    except Exception as exc:
        raise ValidationError(f"Invalid settings update: {exc}") from exc

    # Apply validated values back onto the live Settings object
    for field_name in updates:
        setattr(settings, field_name, getattr(validated, field_name))

    persisted: dict[str, Any] = {
        field_name: getattr(settings, field_name)
        for field_name in sorted(MUTABLE_NON_SECRET_FIELDS)
    }

    path: Path = settings.runtime_settings_path
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(f"{path.name}.tmp")
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(persisted, fh, indent=2)
        fh.write("\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp_path, path)
    return persisted
