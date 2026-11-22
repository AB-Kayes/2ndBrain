from __future__ import annotations

from dataclasses import asdict
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, Field

from api.dependencies import AppContainer, get_container

router = APIRouter(prefix="/api/v1/notes", tags=["Notes"])


class CreateNoteRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    content: str = ""
    folder: str = "notes"
    tags: list[str] = Field(default_factory=list)


class UpdateNoteRequest(BaseModel):
    content: str
    title: str | None = None


class PasteTextIngestRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1)
    folder: str = "notes"
    tags: list[str] = Field(default_factory=list)


class ObsidianPreviewRequest(BaseModel):
    source_path: str = Field(min_length=1)


class ObsidianSyncCommitRequest(BaseModel):
    preview_token: str = Field(min_length=1)
    confirmed: bool = False
    conflict_resolutions: dict[
        str, Literal["keep_managed", "overwrite_with_source", "keep_both"]
    ] = Field(default_factory=dict)
    default_conflict_strategy: Literal["keep_managed", "overwrite_with_source", "keep_both"] = (
        "keep_managed"
    )


@router.get("")
async def list_notes(
    q: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    file_type: str | None = Query(default=None),
    sync_status: str | None = Query(default=None),
    index_status: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.list_notes(
        q=q,
        tag=tag,
        file_type=file_type,
        sync_status=sync_status,
        index_status=index_status,
        limit=limit,
        offset=offset,
    )


@router.get("/tags")
async def list_tags(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    tags = await container.vault_service.list_tags()
    return {"tags": tags}


@router.post("/reconcile")
async def reconcile_index(
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    report = await container.vault_service.reconcile_index()
    return asdict(report)


@router.post("/ingest/upload")
async def ingest_upload(
    files: list[UploadFile] = File(...),
    relative_paths: list[str] | None = Form(default=None),
    folder: str = Form(default="uploads"),
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    payloads: list[tuple[str, bytes]] = []
    for idx, upload in enumerate(files):
        raw_rel = (
            relative_paths[idx]
            if relative_paths and idx < len(relative_paths) and relative_paths[idx].strip()
            else (upload.filename or f"note-{idx}.md")
        )
        content_bytes = await upload.read()
        payloads.append((raw_rel, content_bytes))
    return await container.vault_service.ingest_uploaded_files(
        files=payloads,
        prefix_folder=folder,
    )


@router.post("/ingest/text")
async def ingest_text(
    req: PasteTextIngestRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.create_note(
        title=req.title,
        content=req.content,
        folder=req.folder,
        tags=req.tags,
    )


@router.post("/ingest/obsidian-path/preview")
async def preview_obsidian_path(
    req: ObsidianPreviewRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    result = await container.vault_service.preview_obsidian_sync(req.source_path)
    return asdict(result)


@router.post("/ingest/obsidian-path")
async def commit_obsidian_path(
    req: ObsidianSyncCommitRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.commit_obsidian_sync(
        preview_token=req.preview_token,
        confirmed=req.confirmed,
        conflict_resolutions=req.conflict_resolutions,
        default_conflict_strategy=req.default_conflict_strategy,
    )


@router.post("")
async def create_note(
    req: CreateNoteRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.create_note(
        title=req.title,
        content=req.content,
        folder=req.folder,
        tags=req.tags,
    )


@router.get("/{note_id}")
async def get_note(
    note_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.get_note_detail(note_id)


@router.put("/{note_id}")
async def update_note(
    note_id: str,
    req: UpdateNoteRequest,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.update_note(
        note_id=note_id,
        content=req.content,
        title=req.title,
    )


@router.delete("/{note_id}")
async def delete_note(
    note_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    await container.vault_service.delete_note(note_id)
    return {"deleted": True, "id": note_id}


@router.post("/{note_id}/reindex")
async def reindex_note(
    note_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    return await container.vault_service.reindex_note(note_id)
