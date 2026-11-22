from __future__ import annotations

import contextlib
import hashlib
import json
import math
import os
import re
import secrets
import stat
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import structlog
import yaml

from application.chunker import chunk_document
from application.parser import SUPPORTED_EXTENSIONS, parse_document_bytes
from config.settings import Settings
from domain.errors import (
    InvalidPreviewTokenError,
    NoteNotFoundError,
    PathSecurityError,
    ValidationError,
    VectorStoreError,
)
from domain.models import (
    ParsedDocument,
    ReconcileReport,
    SyncPreviewItem,
    SyncPreviewResult,
)
from infra.database import Database
from ports.embed_gateway import EmbedGateway
from ports.vector_store import VectorStore

logger = structlog.get_logger(__name__)

_IGNORED_DIR_NAMES = frozenset(
    {".obsidian", ".git", ".trash", "node_modules", ".venv", "__pycache__"}
)
_PREVIEW_TTL_MINUTES = 15


def utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", text.strip().lower()).strip("-")
    return cleaned or "untitled"


def is_reparse_or_symlink(path: Path) -> bool:
    """Detect POSIX symlinks as well as Windows NTFS junctions and reparse points."""
    try:
        if path.is_symlink():
            return True
        st = os.lstat(path)
        file_attrs = getattr(st, "st_file_attributes", 0)
        reparse_flag = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x0400)
        return bool(file_attrs & reparse_flag)
    except OSError:
        return True


def sanitize_relative_path(raw_path: str) -> str:
    """Validate and normalize a relative file path against traversal and OS escapes."""
    if not raw_path or "\x00" in raw_path:
        raise PathSecurityError("Invalid empty or null-byte path")

    normalized = raw_path.replace("\\", "/").strip()
    if normalized.startswith("/") or normalized.startswith("//"):
        raise PathSecurityError(f"Absolute or UNC path rejected: {raw_path}")

    parts = [p for p in normalized.split("/") if p and p != "."]
    if not parts:
        raise PathSecurityError(f"Empty path after normalization: {raw_path}")

    for idx, part in enumerate(parts):
        if part == "..":
            raise PathSecurityError(f"Path traversal segment '..' rejected: {raw_path}")
        if ":" in part or (idx == 0 and len(part) >= 2 and part[1] == ":"):
            raise PathSecurityError(f"Drive or colon prefix rejected: {raw_path}")

    return "/".join(parts)


def compute_centroid(embeddings: list[list[float]]) -> list[float]:
    """Compute L2-normalized mean embedding vector across note chunks."""
    if not embeddings:
        return []
    dims = len(embeddings[0])
    sums = [0.0] * dims
    for vec in embeddings:
        for i, val in enumerate(vec):
            sums[i] += val
    count = float(len(embeddings))
    mean = [v / count for v in sums]
    norm = math.sqrt(sum(v * v for v in mean))
    if norm <= 1e-12:
        return mean
    return [v / norm for v in mean]


@dataclass
class _StoredPreview:
    token: str
    source_dir: Path
    vault_name: str
    items: list[SyncPreviewItem]
    file_map: dict[str, Path]
    expires_at: datetime


class VaultService:
    """Manages managed vault files, versioned ChromaDB indexing, 3-hash Obsidian sync, and CRUD."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        embedder: EmbedGateway,
        vector_store: VectorStore,
    ) -> None:
        self._settings = settings
        self._db = db
        self._embedder = embedder
        self._vector_store = vector_store
        self._vault_dir = Path(settings.vault_dir).resolve()
        self._vault_dir.mkdir(parents=True, exist_ok=True)
        self._previews: dict[str, _StoredPreview] = {}

    @property
    def vault_dir(self) -> Path:
        return self._vault_dir

    def _resolve_managed_path(self, relative_path: str) -> Path:
        clean_rel = sanitize_relative_path(relative_path)
        dest = (self._vault_dir / Path(*clean_rel.split("/"))).resolve()
        if not dest.is_relative_to(self._vault_dir):
            raise PathSecurityError(f"Managed path escapes vault root: {relative_path}")
        return dest

    def _write_file_atomic(self, relative_path: str, raw_bytes: bytes) -> Path:
        dest = self._resolve_managed_path(relative_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = dest.parent / f".{dest.name}.{uuid4().hex}.tmp"
        try:
            tmp_path.write_bytes(raw_bytes)
            os.replace(tmp_path, dest)
        finally:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
        return dest

    async def _upsert_note_record_and_index(
        self,
        *,
        relative_path: str,
        raw_bytes: bytes,
        override_title: str | None = None,
        source_origin_path: str | None = None,
        source_hash: str | None = None,
        last_imported_hash: str | None = None,
        sync_status: Literal[
            "managed_only", "synced", "local_modified", "conflict", "source_missing"
        ] = "managed_only",
        existing_note_id: str | None = None,
    ) -> dict[str, Any]:
        if len(raw_bytes) > self._settings.max_file_size_bytes:
            raise ValidationError(
                f"File exceeds max size limit ({self._settings.max_file_size_bytes} bytes)"
            )

        clean_rel = sanitize_relative_path(relative_path)
        parsed = parse_document_bytes(clean_rel, raw_bytes, override_title=override_title)
        content_hash = sha256_bytes(raw_bytes)
        now = utc_now_iso()

        # 1. Atomically write managed file to data/vault/
        self._write_file_atomic(clean_rel, raw_bytes)

        # 2. Persist SQLite metadata with index_status='indexing' while PRESERVING old indexed_hash
        async with self._db.connection() as conn:
            row = None
            if existing_note_id:
                cur = await conn.execute("SELECT * FROM notes WHERE id = ?", (existing_note_id,))
                row = await cur.fetchone()
            if row is None:
                cur = await conn.execute(
                    "SELECT * FROM notes WHERE relative_path = ?", (clean_rel,)
                )
                row = await cur.fetchone()

            if row is None:
                note_id = str(uuid4())
                await conn.execute(
                    """
                    INSERT INTO notes (
                        id, slug, title, relative_path, source_origin_path, file_type,
                        raw_content, frontmatter_json, word_count, char_count, chunk_count,
                        content_hash, indexed_hash, pending_hash, index_status, last_index_error,
                        warnings_json, source_hash, last_imported_hash, managed_hash,
                        sync_status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        note_id,
                        slugify(parsed.title),
                        parsed.title,
                        clean_rel,
                        source_origin_path,
                        parsed.file_type,
                        parsed.raw_content,
                        json.dumps(parsed.frontmatter),
                        parsed.word_count,
                        parsed.char_count,
                        0,
                        content_hash,
                        None,
                        content_hash,
                        "indexing",
                        None,
                        json.dumps(parsed.warnings),
                        source_hash,
                        last_imported_hash,
                        content_hash,
                        sync_status,
                        now,
                        now,
                    ),
                )
            else:
                note_id = str(row["id"])
                eff_origin = (
                    source_origin_path
                    if source_origin_path is not None
                    else row["source_origin_path"]
                )
                eff_source_hash = source_hash if source_hash is not None else row["source_hash"]
                eff_last_imported = (
                    last_imported_hash
                    if last_imported_hash is not None
                    else row["last_imported_hash"]
                )
                await conn.execute(
                    """
                    UPDATE notes SET
                        slug = ?, title = ?, source_origin_path = ?, file_type = ?,
                        raw_content = ?, frontmatter_json = ?, word_count = ?, char_count = ?,
                        content_hash = ?, pending_hash = ?, index_status = 'indexing',
                        last_index_error = NULL, warnings_json = ?,
                        source_hash = ?, last_imported_hash = ?, managed_hash = ?,
                        sync_status = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        slugify(parsed.title),
                        parsed.title,
                        eff_origin,
                        parsed.file_type,
                        parsed.raw_content,
                        json.dumps(parsed.frontmatter),
                        parsed.word_count,
                        parsed.char_count,
                        content_hash,
                        content_hash,
                        json.dumps(parsed.warnings),
                        eff_source_hash,
                        eff_last_imported,
                        content_hash,
                        sync_status,
                        now,
                        note_id,
                    ),
                )
            await conn.commit()

        # 3. Run versioned ChromaDB indexing + SQLite active hash cutover
        await self._index_note_versioned(note_id, content_hash, parsed)
        return await self.get_note_detail(note_id)

    async def _index_note_versioned(
        self,
        note_id: str,
        new_hash: str,
        parsed: ParsedDocument,
    ) -> None:
        """Zero-downtime versioned indexing: upsert/verify -> commit SQLite -> delete old."""
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT indexed_hash, title, file_type, relative_path FROM notes WHERE id = ?",
                (note_id,),
            )
            note_row = await cur.fetchone()
            if note_row is None:
                raise NoteNotFoundError(f"Note '{note_id}' not found")
            old_indexed_hash: str | None = note_row["indexed_hash"]

        chunks = chunk_document(
            note_id=note_id,
            content_hash=new_hash,
            parsed=parsed,
            chunk_size=self._settings.chunk_size_chars,
            chunk_overlap=self._settings.chunk_overlap_chars,
        )

        tags_csv = ",".join(parsed.tags)
        note_meta = {
            "title": parsed.title,
            "file_type": parsed.file_type,
            "relative_path": str(note_row["relative_path"]),
            "tags_csv": tags_csv,
        }

        try:
            if chunks:
                embed_inputs = [
                    (
                        f"{parsed.title}\n{c.heading_path}\n{c.text}"
                        if c.heading_path and parsed.title.lower() not in c.heading_path.lower()
                        else f"{parsed.title}\n{c.text}"
                    )
                    for c in chunks
                ]
                embeddings = await self._embedder.embed_texts(embed_inputs)
                await self._vector_store.upsert_chunks(chunks, embeddings, note_meta)
                expected_chunk_ids = [c.chunk_id for c in chunks]
                if not await self._vector_store.verify_chunks_exist(expected_chunk_ids):
                    raise VectorStoreError("ChromaDB verification failed: missing chunk IDs")

                centroid = compute_centroid(embeddings)
                centroid_id = f"{note_id}::{new_hash}"
                await self._vector_store.upsert_note_centroid(
                    note_id=note_id,
                    content_hash=new_hash,
                    embedding=centroid,
                    metadata=note_meta,
                )
                if not await self._vector_store.verify_centroid_exists(centroid_id):
                    raise VectorStoreError("ChromaDB verification failed: missing centroid")
        except Exception as exc:
            logger.warning(
                "vault.index_failed_preserving_previous",
                note_id=note_id,
                old_indexed_hash=old_indexed_hash,
                pending_hash=new_hash,
                error=str(exc),
            )
            async with self._db.connection() as conn:
                await conn.execute(
                    """
                    UPDATE notes
                    SET index_status = 'failed', last_index_error = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (str(exc), utc_now_iso(), note_id),
                )
                await conn.commit()
            if old_indexed_hash != new_hash:
                with contextlib.suppress(Exception):
                    await self._vector_store.delete_note_version(note_id, new_hash)
            return

        # Commit active indexed_hash + tags + wikilinks + chunk metadata + FTS5 atomically in SQLite
        await self._commit_indexed_sqlite_state(note_id, new_hash, parsed, chunks)

        # Clean up prior vector versions only AFTER SQLite points to new_hash
        try:
            await self._vector_store.delete_note_versions_except(note_id, new_hash)
        except Exception as exc:
            logger.warning(
                "vault.old_vector_cleanup_deferred",
                note_id=note_id,
                active_hash=new_hash,
                error=str(exc),
            )

    async def _commit_indexed_sqlite_state(
        self,
        note_id: str,
        active_hash: str,
        parsed: ParsedDocument,
        chunks: list,
    ) -> None:
        now = utc_now_iso()
        async with self._db.connection() as conn:
            await conn.execute("DELETE FROM note_tags WHERE note_id = ?", (note_id,))
            for tag in parsed.tags:
                await conn.execute(
                    "INSERT OR IGNORE INTO note_tags (note_id, tag) VALUES (?, ?)",
                    (note_id, tag),
                )

            await conn.execute("DELETE FROM note_wikilinks WHERE source_note_id = ?", (note_id,))
            for wl in parsed.wikilinks:
                await conn.execute(
                    """
                    INSERT INTO note_wikilinks
                        (source_note_id, target_title, alias, heading, resolved_target_note_id)
                    VALUES (?, ?, ?, ?, NULL)
                    """,
                    (note_id, wl.target_title, wl.alias, wl.heading),
                )

            await conn.execute("DELETE FROM note_chunks_meta WHERE note_id = ?", (note_id,))
            for c in chunks:
                await conn.execute(
                    """
                    INSERT INTO note_chunks_meta
                        (chunk_id, note_id, content_hash, chunk_index, heading_path,
                         start_char, end_char, page_number, text)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        c.chunk_id,
                        c.note_id,
                        c.content_hash,
                        c.chunk_index,
                        c.heading_path,
                        c.start_char,
                        c.end_char,
                        c.page_number,
                        c.text,
                    ),
                )

            await conn.execute("DELETE FROM notes_fts WHERE note_id = ?", (note_id,))
            await conn.execute(
                "INSERT INTO notes_fts (note_id, title, body, tags) VALUES (?, ?, ?, ?)",
                (note_id, parsed.title, parsed.body_text, " ".join(parsed.tags)),
            )

            await conn.execute(
                """
                UPDATE notes SET
                    indexed_hash = ?,
                    pending_hash = NULL,
                    index_status = 'indexed',
                    chunk_count = ?,
                    last_index_error = NULL,
                    updated_at = ?
                WHERE id = ?
                """,
                (active_hash, len(chunks), now, note_id),
            )
            await conn.commit()

        await self.resolve_all_wikilinks()

    async def resolve_all_wikilinks(self) -> None:
        """Resolve [[target]] references across all non-deleting notes by title, stem, or alias."""
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, title, relative_path, frontmatter_json
                FROM notes
                WHERE index_status != 'deleting'
                """
            )
            rows = await cur.fetchall()
            lookup: dict[str, str] = {}
            for r in rows:
                nid = str(r["id"])
                title_key = str(r["title"]).strip().lower()
                stem_key = Path(str(r["relative_path"])).stem.strip().lower()
                if title_key:
                    lookup[title_key] = nid
                if stem_key:
                    lookup.setdefault(stem_key, nid)
                try:
                    fm = json.loads(str(r["frontmatter_json"] or "{}"))
                    aliases = fm.get("aliases") or fm.get("alias") or []
                    if isinstance(aliases, str):
                        aliases = [aliases]
                    if isinstance(aliases, list):
                        for alias in aliases:
                            ak = str(alias).strip().lower()
                            if ak:
                                lookup.setdefault(ak, nid)
                except json.JSONDecodeError:
                    pass

            wl_cur = await conn.execute("SELECT id, target_title FROM note_wikilinks")
            wl_rows = await wl_cur.fetchall()
            for wl in wl_rows:
                target_key = str(wl["target_title"]).strip().lower()
                resolved_id = lookup.get(target_key)
                await conn.execute(
                    "UPDATE note_wikilinks SET resolved_target_note_id = ? WHERE id = ?",
                    (resolved_id, wl["id"]),
                )
            await conn.commit()

    # ── CRUD & Ingestion ────────────────────────────────────────────────────

    async def create_note(
        self,
        title: str,
        content: str,
        folder: str = "notes",
        tags: list[str] | None = None,
    ) -> dict[str, Any]:
        clean_title = title.strip()
        if not clean_title:
            raise ValidationError("Note title cannot be empty")

        body = content
        if tags:
            clean_tags = [t.strip().lstrip("#").lower() for t in tags if t.strip()]
            if clean_tags and not body.lstrip().startswith("---"):
                fm = yaml.safe_dump({"title": clean_title, "tags": clean_tags}, sort_keys=False)
                body = f"---\n{fm}---\n\n{body}"

        base_slug = slugify(clean_title)
        clean_folder = sanitize_relative_path(folder) if folder.strip() else "notes"
        candidate_rel = f"{clean_folder}/{base_slug}.md"

        async with self._db.connection() as conn:
            suffix = 2
            while True:
                cur = await conn.execute(
                    "SELECT 1 FROM notes WHERE relative_path = ?", (candidate_rel,)
                )
                if await cur.fetchone() is None:
                    break
                candidate_rel = f"{clean_folder}/{base_slug}-{suffix}.md"
                suffix += 1

        return await self._upsert_note_record_and_index(
            relative_path=candidate_rel,
            raw_bytes=body.encode("utf-8"),
            override_title=clean_title,
            sync_status="managed_only",
        )

    async def update_note(
        self,
        note_id: str,
        content: str,
        title: str | None = None,
    ) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM notes WHERE id = ? AND index_status != 'deleting'",
                (note_id,),
            )
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Note '{note_id}' not found")
            if row["file_type"] == "pdf":
                raise ValidationError("PDF notes are read-only; edit Markdown or TXT notes instead")

            next_sync_status: Literal[
                "managed_only", "synced", "local_modified", "conflict", "source_missing"
            ] = "managed_only"
            if row["source_origin_path"]:
                next_sync_status = (
                    "source_missing" if row["sync_status"] == "source_missing" else "local_modified"
                )

        return await self._upsert_note_record_and_index(
            relative_path=str(row["relative_path"]),
            raw_bytes=content.encode("utf-8"),
            override_title=title.strip() if title and title.strip() else None,
            source_origin_path=row["source_origin_path"],
            source_hash=row["source_hash"],
            last_imported_hash=row["last_imported_hash"],
            sync_status=next_sync_status,
            existing_note_id=note_id,
        )

    async def delete_note(self, note_id: str) -> None:
        async with self._db.connection() as conn:
            cur = await conn.execute("SELECT relative_path FROM notes WHERE id = ?", (note_id,))
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Note '{note_id}' not found")
            rel_path = str(row["relative_path"])
            await conn.execute(
                "UPDATE notes SET index_status = 'deleting', updated_at = ? WHERE id = ?",
                (utc_now_iso(), note_id),
            )
            await conn.commit()

        await self._vector_store.delete_note_all_versions(note_id)

        try:
            managed_file = self._resolve_managed_path(rel_path)
            if managed_file.is_file():
                managed_file.unlink(missing_ok=True)
        except PathSecurityError:
            pass

        async with self._db.connection() as conn:
            await conn.execute("DELETE FROM notes_fts WHERE note_id = ?", (note_id,))
            await conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            await conn.commit()

        await self.resolve_all_wikilinks()

    async def reindex_note(self, note_id: str) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT relative_path, title, source_origin_path, source_hash,
                       last_imported_hash, sync_status
                FROM notes
                WHERE id = ? AND index_status != 'deleting'
                """,
                (note_id,),
            )
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Note '{note_id}' not found")

        managed_file = self._resolve_managed_path(str(row["relative_path"]))
        if not managed_file.is_file():
            raise ValidationError("Managed file is missing on disk")
        raw_bytes = managed_file.read_bytes()
        return await self._upsert_note_record_and_index(
            relative_path=str(row["relative_path"]),
            raw_bytes=raw_bytes,
            source_origin_path=row["source_origin_path"],
            source_hash=row["source_hash"],
            last_imported_hash=row["last_imported_hash"],
            sync_status=row["sync_status"],
            existing_note_id=note_id,
        )

    async def ingest_uploaded_files(
        self,
        files: list[tuple[str, bytes]],
        prefix_folder: str = "uploads",
    ) -> dict[str, Any]:
        if not files:
            raise ValidationError("No files provided")
        if len(files) > self._settings.max_sync_files:
            raise ValidationError(
                f"Upload batch exceeds max file limit ({self._settings.max_sync_files})"
            )

        clean_prefix = sanitize_relative_path(prefix_folder)
        imported: list[dict[str, Any]] = []
        skipped: list[dict[str, str]] = []

        for raw_rel, raw_bytes in files:
            clean_rel = sanitize_relative_path(raw_rel)
            ext = Path(clean_rel).suffix.lower()
            if ext not in SUPPORTED_EXTENSIONS:
                skipped.append({"path": clean_rel, "reason": f"Unsupported extension '{ext}'"})
                continue
            if len(raw_bytes) > self._settings.max_file_size_bytes:
                skipped.append({"path": clean_rel, "reason": "Exceeds maximum file size"})
                continue

            managed_rel = f"{clean_prefix}/{clean_rel}"
            detail = await self._upsert_note_record_and_index(
                relative_path=managed_rel,
                raw_bytes=raw_bytes,
                sync_status="managed_only",
            )
            imported.append(
                {
                    "id": detail["id"],
                    "title": detail["title"],
                    "relative_path": detail["relative_path"],
                    "index_status": detail["index_status"],
                    "warnings": detail["warnings"],
                }
            )

        return {
            "imported_count": len(imported),
            "skipped_count": len(skipped),
            "imported": imported,
            "skipped": skipped,
        }

    # ── Local Obsidian Path Sync (Allowlist + Reparse Guards + 3-Hash Matrix) ─

    def _validate_obsidian_source_dir(self, raw_source_path: str) -> Path:
        allowed_roots = self._settings.parsed_obsidian_roots
        if not allowed_roots:
            raise PathSecurityError(
                "Local path sync is disabled: configure ALLOWED_OBSIDIAN_ROOTS in .env first."
            )

        raw = Path(raw_source_path.strip())
        if not raw_source_path.strip() or "\x00" in raw_source_path:
            raise PathSecurityError("Invalid empty source path")
        if not raw.exists():
            raise PathSecurityError("Source path does not exist")
        if is_reparse_or_symlink(raw):
            raise PathSecurityError(
                "Symlinks and Windows junctions are not permitted as sync roots"
            )
        if not raw.is_dir():
            raise PathSecurityError("Source path must be a directory")

        resolved = raw.resolve()
        # Check ancestors up to matched allowlisted root for hidden symlink/junction segments
        matched_root: Path | None = None
        for root in allowed_roots:
            if resolved.is_relative_to(root):
                matched_root = root
                break
        if matched_root is None:
            raise PathSecurityError(
                "Source path is outside ALLOWED_OBSIDIAN_ROOTS configured in .env"
            )

        cursor = raw
        while True:
            if is_reparse_or_symlink(cursor):
                raise PathSecurityError(f"Reparse point or symlink rejected in path: {cursor}")
            if cursor.resolve() == matched_root or cursor.parent == cursor:
                break
            cursor = cursor.parent

        return resolved

    def _walk_safe_source_files(
        self, source_dir: Path
    ) -> tuple[list[tuple[str, Path]], list[SyncPreviewItem]]:
        found: list[tuple[str, Path]] = []
        skipped: list[SyncPreviewItem] = []

        for dirpath, dirnames, filenames in os.walk(source_dir, topdown=True, followlinks=False):
            current_dir = Path(dirpath)
            safe_subdirs: list[str] = []
            for dname in sorted(dirnames):
                if dname in _IGNORED_DIR_NAMES or dname.startswith("."):
                    continue
                sub = current_dir / dname
                if is_reparse_or_symlink(sub):
                    rel_skip = sub.relative_to(source_dir).as_posix()
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_skip,
                            source_origin_path=str(sub),
                            action="skipped",
                            reason="Skipped symlink or Windows junction directory",
                        )
                    )
                    continue
                safe_subdirs.append(dname)
            dirnames[:] = safe_subdirs

            for fname in sorted(filenames):
                if fname.startswith("."):
                    continue
                fpath = current_dir / fname
                rel_posix = fpath.relative_to(source_dir).as_posix()
                if is_reparse_or_symlink(fpath):
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_posix,
                            source_origin_path=str(fpath),
                            action="skipped",
                            reason="Skipped symlink or reparse-point file",
                        )
                    )
                    continue

                ext = fpath.suffix.lower()
                if ext not in SUPPORTED_EXTENSIONS:
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_posix,
                            source_origin_path=str(fpath.resolve()),
                            action="skipped",
                            reason=f"Unsupported extension '{ext}'",
                        )
                    )
                    continue

                try:
                    size = fpath.stat().st_size
                except OSError as exc:
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_posix,
                            source_origin_path=str(fpath),
                            action="skipped",
                            reason=f"Unreadable file: {exc}",
                        )
                    )
                    continue

                if size > self._settings.max_file_size_bytes:
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_posix,
                            source_origin_path=str(fpath.resolve()),
                            action="skipped",
                            reason="Exceeds maximum file size limit",
                        )
                    )
                    continue

                resolved_file = fpath.resolve()
                if not resolved_file.is_relative_to(source_dir):
                    skipped.append(
                        SyncPreviewItem(
                            relative_path=rel_posix,
                            source_origin_path=str(fpath),
                            action="skipped",
                            reason="Resolved file path escapes source root",
                        )
                    )
                    continue

                found.append((rel_posix, resolved_file))
                if len(found) > self._settings.max_sync_files:
                    raise ValidationError(
                        f"Source directory exceeds MAX_SYNC_FILES ({self._settings.max_sync_files})"
                    )

        return found, skipped

    async def preview_obsidian_sync(self, source_path: str) -> SyncPreviewResult:
        source_dir = self._validate_obsidian_source_dir(source_path)
        vault_name = slugify(source_dir.name)
        files, skipped_items = self._walk_safe_source_files(source_dir)

        # Purge expired preview tokens
        now_dt = datetime.now(UTC)
        self._previews = {tok: pv for tok, pv in self._previews.items() if pv.expires_at > now_dt}

        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, relative_path, source_origin_path, source_hash,
                       last_imported_hash, managed_hash, sync_status
                FROM notes
                WHERE index_status != 'deleting'
                """
            )
            existing_rows = await cur.fetchall()

        by_origin: dict[str, Any] = {}
        by_rel: dict[str, Any] = {}
        for row in existing_rows:
            if row["source_origin_path"]:
                by_origin[str(Path(str(row["source_origin_path"])).resolve())] = row
            by_rel[str(row["relative_path"])] = row

        items: list[SyncPreviewItem] = []
        file_map: dict[str, Path] = {}
        seen_note_ids: set[str] = set()

        for rel_posix, fpath in files:
            managed_rel = f"obsidian/{vault_name}/{rel_posix}"
            origin_str = str(fpath)
            src_hash = sha256_bytes(fpath.read_bytes())
            existing = by_origin.get(origin_str) or by_rel.get(managed_rel)
            file_map[managed_rel] = fpath

            if existing is None:
                items.append(
                    SyncPreviewItem(
                        relative_path=managed_rel,
                        source_origin_path=origin_str,
                        action="new",
                        source_hash=src_hash,
                    )
                )
                continue

            nid = str(existing["id"])
            seen_note_ids.add(nid)
            last_imp = existing["last_imported_hash"]
            managed_h = str(existing["managed_hash"])

            source_changed = src_hash != last_imp
            managed_changed = managed_h != last_imp

            if not source_changed and not managed_changed:
                action: Literal[
                    "new",
                    "update",
                    "unchanged",
                    "local_preserved",
                    "conflict",
                    "source_missing",
                    "skipped",
                ] = "unchanged"
            elif source_changed and not managed_changed:
                action = "update"
            elif not source_changed and managed_changed:
                action = "local_preserved"
            else:
                action = "conflict"

            items.append(
                SyncPreviewItem(
                    relative_path=str(existing["relative_path"]),
                    source_origin_path=origin_str,
                    action=action,
                    note_id=nid,
                    source_hash=src_hash,
                    last_imported_hash=last_imp,
                    managed_hash=managed_h,
                )
            )
            file_map[str(existing["relative_path"])] = fpath

        # Detect previously imported files under this source_dir that vanished on disk
        for row in existing_rows:
            nid = str(row["id"])
            origin_raw = row["source_origin_path"]
            if not origin_raw or nid in seen_note_ids:
                continue
            try:
                origin_path = Path(str(origin_raw)).resolve()
            except OSError:
                continue
            if origin_path.is_relative_to(source_dir) and not origin_path.exists():
                items.append(
                    SyncPreviewItem(
                        relative_path=str(row["relative_path"]),
                        source_origin_path=str(origin_path),
                        action="source_missing",
                        note_id=nid,
                        source_hash=row["source_hash"],
                        last_imported_hash=row["last_imported_hash"],
                        managed_hash=str(row["managed_hash"]),
                        reason="Original file disappeared; managed note will be preserved.",
                    )
                )

        items.extend(skipped_items)
        counts = {
            "new": sum(1 for i in items if i.action == "new"),
            "update": sum(1 for i in items if i.action == "update"),
            "unchanged": sum(1 for i in items if i.action == "unchanged"),
            "local_preserved": sum(1 for i in items if i.action == "local_preserved"),
            "conflict": sum(1 for i in items if i.action == "conflict"),
            "source_missing": sum(1 for i in items if i.action == "source_missing"),
            "skipped": sum(1 for i in items if i.action == "skipped"),
        }

        token = secrets.token_urlsafe(24)
        expires_dt = now_dt + timedelta(minutes=_PREVIEW_TTL_MINUTES)
        self._previews[token] = _StoredPreview(
            token=token,
            source_dir=source_dir,
            vault_name=vault_name,
            items=items,
            file_map=file_map,
            expires_at=expires_dt,
        )

        return SyncPreviewResult(
            preview_token=token,
            source_path=str(source_dir),
            vault_name=vault_name,
            items=items,
            counts=counts,
            expires_at=expires_dt.isoformat(),
        )

    async def commit_obsidian_sync(
        self,
        preview_token: str,
        confirmed: bool,
        conflict_resolutions: dict[
            str, Literal["keep_managed", "overwrite_with_source", "keep_both"]
        ]
        | None = None,
        default_conflict_strategy: Literal[
            "keep_managed", "overwrite_with_source", "keep_both"
        ] = "keep_managed",
    ) -> dict[str, Any]:
        if not confirmed:
            raise ValidationError("Obsidian sync requires explicit confirmation (confirmed=true)")

        stored = self._previews.get(preview_token)
        if stored is None or stored.expires_at <= datetime.now(UTC):
            self._previews.pop(preview_token, None)
            raise InvalidPreviewTokenError("Preview token is invalid or expired; run preview again")

        # Consume token on commit attempt
        self._previews.pop(preview_token, None)
        resolutions = conflict_resolutions or {}

        applied = {
            "imported_new": 0,
            "updated": 0,
            "unchanged": 0,
            "local_preserved": 0,
            "conflicts_kept_managed": 0,
            "conflicts_overwritten": 0,
            "conflicts_kept_both": 0,
            "source_missing_marked": 0,
            "skipped": 0,
        }
        conflict_details: list[dict[str, Any]] = []

        for item in stored.items:
            if item.action == "unchanged":
                applied["unchanged"] += 1
                continue
            if item.action == "skipped":
                applied["skipped"] += 1
                continue

            if item.action == "source_missing" and item.note_id:
                async with self._db.connection() as conn:
                    await conn.execute(
                        "UPDATE notes SET sync_status = 'source_missing', "
                        "updated_at = ? WHERE id = ?",
                        (utc_now_iso(), item.note_id),
                    )
                    await conn.commit()
                applied["source_missing_marked"] += 1
                continue

            if item.action == "local_preserved" and item.note_id:
                async with self._db.connection() as conn:
                    await conn.execute(
                        "UPDATE notes SET sync_status = 'local_modified', "
                        "updated_at = ? WHERE id = ?",
                        (utc_now_iso(), item.note_id),
                    )
                    await conn.commit()
                applied["local_preserved"] += 1
                continue

            src_file = stored.file_map.get(item.relative_path)
            if src_file is None or not src_file.is_file() or is_reparse_or_symlink(src_file):
                applied["skipped"] += 1
                continue
            raw_bytes = src_file.read_bytes()
            live_hash = sha256_bytes(raw_bytes)

            if item.action == "new":
                await self._upsert_note_record_and_index(
                    relative_path=item.relative_path,
                    raw_bytes=raw_bytes,
                    source_origin_path=str(src_file),
                    source_hash=live_hash,
                    last_imported_hash=live_hash,
                    sync_status="synced",
                )
                applied["imported_new"] += 1
            elif item.action == "update":
                await self._upsert_note_record_and_index(
                    relative_path=item.relative_path,
                    raw_bytes=raw_bytes,
                    source_origin_path=str(src_file),
                    source_hash=live_hash,
                    last_imported_hash=live_hash,
                    sync_status="synced",
                    existing_note_id=item.note_id,
                )
                applied["updated"] += 1
            elif item.action == "conflict" and item.note_id:
                strategy = resolutions.get(item.relative_path, default_conflict_strategy)
                if strategy == "overwrite_with_source":
                    await self._upsert_note_record_and_index(
                        relative_path=item.relative_path,
                        raw_bytes=raw_bytes,
                        source_origin_path=str(src_file),
                        source_hash=live_hash,
                        last_imported_hash=live_hash,
                        sync_status="synced",
                        existing_note_id=item.note_id,
                    )
                    applied["conflicts_overwritten"] += 1
                elif strategy == "keep_both":
                    async with self._db.connection() as conn:
                        await conn.execute(
                            "UPDATE notes SET source_hash = ?, sync_status = 'local_modified', "
                            "updated_at = ? WHERE id = ?",
                            (live_hash, utc_now_iso(), item.note_id),
                        )
                        await conn.commit()
                    p = Path(item.relative_path)
                    copy_rel = (
                        f"{p.parent.as_posix()}/{p.stem} (Obsidian Copy {live_hash[:8]}){p.suffix}"
                    )
                    await self._upsert_note_record_and_index(
                        relative_path=copy_rel,
                        raw_bytes=raw_bytes,
                        source_origin_path=None,
                        source_hash=live_hash,
                        last_imported_hash=live_hash,
                        sync_status="managed_only",
                    )
                    applied["conflicts_kept_both"] += 1
                else:
                    # keep_managed: preserve managed file and mark conflict clearly
                    async with self._db.connection() as conn:
                        await conn.execute(
                            "UPDATE notes SET source_hash = ?, sync_status = 'conflict', "
                            "updated_at = ? WHERE id = ?",
                            (live_hash, utc_now_iso(), item.note_id),
                        )
                        await conn.commit()
                    applied["conflicts_kept_managed"] += 1
                    conflict_details.append(
                        {
                            "note_id": item.note_id,
                            "relative_path": item.relative_path,
                            "source_hash": live_hash,
                            "managed_hash": item.managed_hash,
                        }
                    )

        return {
            "source_path": str(stored.source_dir),
            "vault_name": stored.vault_name,
            "summary": applied,
            "unresolved_conflicts": conflict_details,
        }

    # ── Startup & Manual Reconciliation (Filesystem + SQLite + Chroma GC) ───

    async def reconcile_index(self) -> ReconcileReport:
        report = ReconcileReport()

        # 1. Load current SQLite notes
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, relative_path, content_hash, indexed_hash, index_status,
                       source_origin_path, source_hash, last_imported_hash, sync_status
                FROM notes
                """
            )
            rows = await cur.fetchall()

        rows_by_rel = {str(r["relative_path"]): r for r in rows}

        # 2. Filesystem scan: detect orphaned managed files missing SQLite records
        disk_rel_paths: set[str] = set()
        if self._vault_dir.exists():
            for dirpath, _dirnames, filenames in os.walk(self._vault_dir, followlinks=False):
                cdir = Path(dirpath)
                for fname in filenames:
                    if fname.endswith(".tmp") or fname.startswith("."):
                        continue
                    fpath = cdir / fname
                    if fpath.suffix.lower() not in SUPPORTED_EXTENSIONS:
                        continue
                    if is_reparse_or_symlink(fpath):
                        continue
                    rel_posix = fpath.relative_to(self._vault_dir).as_posix()
                    disk_rel_paths.add(rel_posix)
                    if rel_posix not in rows_by_rel:
                        try:
                            raw_bytes = fpath.read_bytes()
                            await self._upsert_note_record_and_index(
                                relative_path=rel_posix,
                                raw_bytes=raw_bytes,
                                sync_status="managed_only",
                            )
                            report.registered_orphan_files += 1
                        except Exception as exc:
                            logger.warning(
                                "reconcile.orphan_register_failed",
                                relative_path=rel_posix,
                                error=str(exc),
                            )

        # 3. Complete stuck deletes & recover pending/indexing/failed/hash-drift rows
        for r in rows:
            nid = str(r["id"])
            rel = str(r["relative_path"])
            status = str(r["index_status"])

            if status == "deleting":
                await self._vector_store.delete_note_all_versions(nid)
                try:
                    mfile = self._resolve_managed_path(rel)
                    if mfile.is_file():
                        mfile.unlink(missing_ok=True)
                except PathSecurityError:
                    pass
                async with self._db.connection() as conn:
                    await conn.execute("DELETE FROM notes_fts WHERE note_id = ?", (nid,))
                    await conn.execute("DELETE FROM notes WHERE id = ?", (nid,))
                    await conn.commit()
                report.completed_deletes += 1
                continue

            if rel not in disk_rel_paths:
                async with self._db.connection() as conn:
                    await conn.execute(
                        """
                        UPDATE notes
                        SET index_status = 'failed',
                            last_index_error = 'Managed file missing on disk',
                            updated_at = ?
                        WHERE id = ?
                        """,
                        (utc_now_iso(), nid),
                    )
                    await conn.commit()
                report.missing_managed_files += 1
                continue

            needs_reindex = (
                status in ("pending", "indexing", "failed")
                or r["content_hash"] != r["indexed_hash"]
            )
            if needs_reindex:
                try:
                    detail = await self.reindex_note(nid)
                    if detail["index_status"] == "indexed":
                        report.reindexed_notes += 1
                    else:
                        report.failed_notes += 1
                except Exception:
                    report.failed_notes += 1

        # 4. ChromaDB Vector GC: keep ONLY (note_id, active_indexed_hash) pairs present in SQLite
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, indexed_hash
                FROM notes
                WHERE index_status != 'deleting' AND indexed_hash IS NOT NULL
                """
            )
            active_rows = await cur.fetchall()
        active_map = {str(r["id"]): str(r["indexed_hash"]) for r in active_rows}

        stale_chunk_ids = [
            cid
            for cid, nid, ch in await self._vector_store.list_all_chunk_keys()
            if active_map.get(nid) != ch
        ]
        if stale_chunk_ids:
            await self._vector_store.delete_chunk_ids(stale_chunk_ids)
            report.purged_orphan_chunks = len(stale_chunk_ids)

        stale_centroid_ids = [
            cid
            for cid, nid, ch in await self._vector_store.list_all_centroid_keys()
            if active_map.get(nid) != ch
        ]
        if stale_centroid_ids:
            await self._vector_store.delete_centroid_ids(stale_centroid_ids)
            report.purged_orphan_centroids = len(stale_centroid_ids)

        return report

    # ── Read Queries ────────────────────────────────────────────────────────

    async def list_notes(
        self,
        *,
        q: str | None = None,
        tag: str | None = None,
        file_type: str | None = None,
        sync_status: str | None = None,
        index_status: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> dict[str, Any]:
        clauses = ["n.index_status != 'deleting'"]
        params: list[Any] = []

        if q and q.strip():
            like = f"%{q.strip().lower()}%"
            clauses.append("(LOWER(n.title) LIKE ? OR LOWER(n.relative_path) LIKE ?)")
            params.extend([like, like])
        if file_type:
            clauses.append("n.file_type = ?")
            params.append(file_type.lower())
        if sync_status:
            clauses.append("n.sync_status = ?")
            params.append(sync_status)
        if index_status:
            clauses.append("n.index_status = ?")
            params.append(index_status)
        if tag:
            clauses.append(
                "EXISTS (SELECT 1 FROM note_tags t WHERE t.note_id = n.id AND t.tag = ?)"
            )
            params.append(tag.strip().lstrip("#").lower())

        where_sql = " AND ".join(clauses)
        async with self._db.connection() as conn:
            cnt_cur = await conn.execute(
                f"SELECT COUNT(*) AS cnt FROM notes n WHERE {where_sql}", params
            )
            total = int((await cnt_cur.fetchone())["cnt"])

            cur = await conn.execute(
                f"""
                SELECT n.id, n.slug, n.title, n.relative_path, n.file_type,
                       n.word_count, n.char_count, n.chunk_count,
                       n.index_status, n.sync_status, n.last_index_error,
                       n.warnings_json, n.created_at, n.updated_at
                FROM notes n
                WHERE {where_sql}
                ORDER BY n.updated_at DESC
                LIMIT ? OFFSET ?
                """,
                [*params, limit, offset],
            )
            rows = await cur.fetchall()
            note_ids = [str(r["id"]) for r in rows]
            tags_by_note = await self._fetch_tags_map(conn, note_ids)

        items = [
            {
                "id": str(r["id"]),
                "slug": str(r["slug"]),
                "title": str(r["title"]),
                "relative_path": str(r["relative_path"]),
                "file_type": str(r["file_type"]),
                "word_count": int(r["word_count"]),
                "char_count": int(r["char_count"]),
                "chunk_count": int(r["chunk_count"]),
                "index_status": str(r["index_status"]),
                "sync_status": str(r["sync_status"]),
                "last_index_error": r["last_index_error"],
                "warnings": json.loads(str(r["warnings_json"] or "[]")),
                "tags": tags_by_note.get(str(r["id"]), []),
                "created_at": str(r["created_at"]),
                "updated_at": str(r["updated_at"]),
            }
            for r in rows
        ]
        return {"total": total, "limit": limit, "offset": offset, "items": items}

    async def get_note_detail(self, note_id: str) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM notes WHERE id = ? AND index_status != 'deleting'",
                (note_id,),
            )
            row = await cur.fetchone()
            if row is None:
                raise NoteNotFoundError(f"Note '{note_id}' not found")

            tags_cur = await conn.execute(
                "SELECT tag FROM note_tags WHERE note_id = ? ORDER BY tag ASC", (note_id,)
            )
            tags = [str(t["tag"]) for t in await tags_cur.fetchall()]

            out_cur = await conn.execute(
                """
                SELECT w.target_title, w.alias, w.heading,
                       w.resolved_target_note_id, n.title AS resolved_title
                FROM note_wikilinks w
                LEFT JOIN notes n ON n.id = w.resolved_target_note_id
                WHERE w.source_note_id = ?
                """,
                (note_id,),
            )
            outgoing = [
                {
                    "target_title": str(w["target_title"]),
                    "alias": w["alias"],
                    "heading": w["heading"],
                    "resolved_note_id": w["resolved_target_note_id"],
                    "resolved_title": w["resolved_title"],
                }
                for w in await out_cur.fetchall()
            ]

            in_cur = await conn.execute(
                """
                SELECT DISTINCT n.id, n.title, n.relative_path
                FROM note_wikilinks w
                JOIN notes n ON n.id = w.source_note_id
                WHERE w.resolved_target_note_id = ? AND n.index_status != 'deleting'
                ORDER BY n.title ASC
                """,
                (note_id,),
            )
            backlinks = [
                {
                    "note_id": str(b["id"]),
                    "title": str(b["title"]),
                    "relative_path": str(b["relative_path"]),
                }
                for b in await in_cur.fetchall()
            ]

            chunks_cur = await conn.execute(
                """
                SELECT chunk_id, chunk_index, heading_path, start_char, end_char, page_number, text
                FROM note_chunks_meta
                WHERE note_id = ?
                ORDER BY chunk_index ASC
                """,
                (note_id,),
            )
            chunks = [
                {
                    "chunk_id": str(c["chunk_id"]),
                    "chunk_index": int(c["chunk_index"]),
                    "heading_path": str(c["heading_path"]),
                    "start_char": int(c["start_char"]),
                    "end_char": int(c["end_char"]),
                    "page_number": c["page_number"],
                    "text": str(c["text"]),
                }
                for c in await chunks_cur.fetchall()
            ]

        return {
            "id": str(row["id"]),
            "slug": str(row["slug"]),
            "title": str(row["title"]),
            "relative_path": str(row["relative_path"]),
            "source_origin_path": row["source_origin_path"],
            "file_type": str(row["file_type"]),
            "raw_content": str(row["raw_content"]),
            "frontmatter": json.loads(str(row["frontmatter_json"] or "{}")),
            "word_count": int(row["word_count"]),
            "char_count": int(row["char_count"]),
            "chunk_count": int(row["chunk_count"]),
            "content_hash": str(row["content_hash"]),
            "indexed_hash": row["indexed_hash"],
            "index_status": str(row["index_status"]),
            "last_index_error": row["last_index_error"],
            "warnings": json.loads(str(row["warnings_json"] or "[]")),
            "source_hash": row["source_hash"],
            "last_imported_hash": row["last_imported_hash"],
            "managed_hash": str(row["managed_hash"]),
            "sync_status": str(row["sync_status"]),
            "tags": tags,
            "outgoing_links": outgoing,
            "backlinks": backlinks,
            "chunks": chunks,
            "created_at": str(row["created_at"]),
            "updated_at": str(row["updated_at"]),
        }

    async def list_tags(self) -> list[dict[str, Any]]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT t.tag, COUNT(*) AS count
                FROM note_tags t
                JOIN notes n ON n.id = t.note_id
                WHERE n.index_status != 'deleting'
                GROUP BY t.tag
                ORDER BY count DESC, t.tag ASC
                """
            )
            return [{"tag": str(r["tag"]), "count": int(r["count"])} for r in await cur.fetchall()]

    async def get_stats(self) -> dict[str, Any]:
        async with self._db.connection() as conn:
            cur = await conn.execute(
                """
                SELECT
                    COUNT(*) AS total_notes,
                    SUM(CASE WHEN index_status = 'indexed' THEN 1 ELSE 0 END) AS indexed_notes,
                    SUM(
                        CASE WHEN index_status IN ('pending', 'indexing') THEN 1 ELSE 0 END
                    ) AS pending_notes,
                    SUM(CASE WHEN index_status = 'failed' THEN 1 ELSE 0 END) AS failed_notes,
                    SUM(CASE WHEN sync_status = 'conflict' THEN 1 ELSE 0 END) AS conflict_notes,
                    SUM(
                        CASE WHEN sync_status = 'source_missing' THEN 1 ELSE 0 END
                    ) AS source_missing_notes,
                    COALESCE(SUM(word_count), 0) AS total_words,
                    COALESCE(SUM(chunk_count), 0) AS total_chunks
                FROM notes
                WHERE index_status != 'deleting'
                """
            )
            row = await cur.fetchone()
            tag_cur = await conn.execute(
                """
                SELECT COUNT(DISTINCT t.tag) AS total_tags
                FROM note_tags t
                JOIN notes n ON n.id = t.note_id
                WHERE n.index_status != 'deleting'
                """
            )
            tag_row = await tag_cur.fetchone()
            wl_cur = await conn.execute(
                """
                SELECT COUNT(*) AS total_wikilinks
                FROM note_wikilinks w
                JOIN notes n ON n.id = w.source_note_id
                WHERE n.index_status != 'deleting'
                """
            )
            wl_row = await wl_cur.fetchone()
        chroma_chunks = await self._vector_store.count_chunks()
        return {
            "total_notes": int(row["total_notes"] or 0),
            "indexed_notes": int(row["indexed_notes"] or 0),
            "pending_notes": int(row["pending_notes"] or 0),
            "failed_notes": int(row["failed_notes"] or 0),
            "conflict_notes": int(row["conflict_notes"] or 0),
            "source_missing_notes": int(row["source_missing_notes"] or 0),
            "total_words": int(row["total_words"] or 0),
            "total_chunks": int(row["total_chunks"] or 0),
            "total_tags": int(tag_row["total_tags"] or 0),
            "total_wikilinks": int(wl_row["total_wikilinks"] or 0),
            "chroma_chunks": chroma_chunks,
            "vector_chunk_count": chroma_chunks,
            "embedding_model": self._embedder.model_name,
            "embedding_dimensions": self._embedder.embedding_dimensions,
        }

    async def _fetch_tags_map(self, conn, note_ids: list[str]) -> dict[str, list[str]]:
        if not note_ids:
            return {}
        placeholders = ",".join("?" for _ in note_ids)
        cur = await conn.execute(
            f"SELECT note_id, tag FROM note_tags "
            f"WHERE note_id IN ({placeholders}) ORDER BY tag ASC",
            note_ids,
        )
        mapping: dict[str, list[str]] = {}
        for row in await cur.fetchall():
            mapping.setdefault(str(row["note_id"]), []).append(str(row["tag"]))
        return mapping
