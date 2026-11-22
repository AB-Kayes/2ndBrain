from __future__ import annotations

import getpass
import os
import subprocess
from pathlib import Path

import structlog

from domain.errors import ValidationError

logger = structlog.get_logger(__name__)

ALLOWED_SECRET_KEYS: frozenset[str] = frozenset({"GROQ_API_KEY", "GEMINI_API_KEY"})


def _sanitize_env_value(value: str) -> str:
    cleaned = value.strip()
    if "\n" in cleaned or "\r" in cleaned or "\x00" in cleaned:
        raise ValidationError("Secret values must not contain newline or null characters.")
    return cleaned


def _harden_env_permissions(env_path: Path) -> None:
    """Restrict .env file permissions to the current user (best-effort on restricted sandboxes)."""
    if os.name == "nt":
        try:
            username = os.environ.get("USERNAME") or getpass.getuser()
            subprocess.run(
                [
                    "icacls",
                    str(env_path),
                    "/inheritance:r",
                    "/grant:r",
                    f"{username}:(R,W)",
                ],
                check=False,
                capture_output=True,
                text=True,
                timeout=5,
            )
        except Exception as exc:  # pragma: no cover - OS specific fallback
            logger.warning("secrets.icacls_warning", error=str(exc))
    else:
        try:
            os.chmod(env_path, 0o600)
        except OSError as exc:  # pragma: no cover
            logger.warning("secrets.chmod_warning", error=str(exc))


def update_env_secrets(
    env_path: Path,
    updates: dict[str, str | None],
    *,
    update_process_env: bool = True,
) -> list[str]:
    """Atomically update strictly allowlisted API keys inside .env without touching other lines.

    Passing None ignores that key; passing "" clears the key; passing a non-empty string updates it.
    Returns the list of key names updated (never returns secret values).
    """
    normalized: dict[str, str] = {}
    for raw_key, raw_val in updates.items():
        key = raw_key.strip().upper()
        if key not in ALLOWED_SECRET_KEYS:
            raise ValidationError(f"Unsupported secret key: {raw_key}")
        if raw_val is None:
            continue
        normalized[key] = _sanitize_env_value(raw_val)

    if not normalized:
        return []

    env_path = Path(env_path)
    env_path.parent.mkdir(parents=True, exist_ok=True)
    existing_lines: list[str] = []
    if env_path.exists():
        existing_lines = env_path.read_text(encoding="utf-8").splitlines()

    remaining = dict(normalized)
    output_lines: list[str] = []

    for line in existing_lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in line:
            key_part = line.split("=", 1)[0].strip().upper()
            if key_part in remaining:
                output_lines.append(f"{key_part}={remaining.pop(key_part)}")
                continue
        output_lines.append(line)

    for key_part, val in remaining.items():
        output_lines.append(f"{key_part}={val}")

    tmp_path = env_path.with_name(f"{env_path.name}.tmp")
    content = "\n".join(output_lines) + "\n"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(content)
        fh.flush()
        os.fsync(fh.fileno())

    os.replace(tmp_path, env_path)
    _harden_env_permissions(env_path)

    if update_process_env:
        for key_part, val in normalized.items():
            os.environ[key_part] = val

    updated_keys = sorted(normalized.keys())
    logger.info("secrets.env_updated", updated_keys=updated_keys)
    return updated_keys
