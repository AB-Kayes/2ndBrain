from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from domain.errors import (
    EmbedProviderError,
    InvalidAPIKeyError,
    InvalidPreviewTokenError,
    LLMProviderError,
    LocalPrivateModeError,
    NonRetryableLLMError,
    NoteNotFoundError,
    PathSecurityError,
    StreamInterruptedError,
    SyncConflictError,
    ValidationError,
    VectorStoreError,
)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ValidationError)
    async def _handle_validation(_request: Request, exc: ValidationError) -> JSONResponse:
        return JSONResponse(status_code=400, content={"detail": exc.message})

    @app.exception_handler(PathSecurityError)
    async def _handle_path_security(_request: Request, exc: PathSecurityError) -> JSONResponse:
        return JSONResponse(status_code=403, content={"detail": exc.message})

    @app.exception_handler(NoteNotFoundError)
    async def _handle_not_found(_request: Request, exc: NoteNotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": exc.message})

    @app.exception_handler(InvalidPreviewTokenError)
    async def _handle_preview_token(
        _request: Request, exc: InvalidPreviewTokenError
    ) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": exc.message})

    @app.exception_handler(SyncConflictError)
    async def _handle_sync_conflict(_request: Request, exc: SyncConflictError) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": exc.message})

    @app.exception_handler(InvalidAPIKeyError)
    async def _handle_invalid_key(_request: Request, exc: InvalidAPIKeyError) -> JSONResponse:
        return JSONResponse(status_code=502, content={"detail": exc.message})

    @app.exception_handler(NonRetryableLLMError)
    async def _handle_non_retryable_llm(
        _request: Request, exc: NonRetryableLLMError
    ) -> JSONResponse:
        return JSONResponse(status_code=502, content={"detail": exc.message})

    @app.exception_handler(LocalPrivateModeError)
    async def _handle_local_private(_request: Request, exc: LocalPrivateModeError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": exc.message})

    @app.exception_handler(StreamInterruptedError)
    async def _handle_stream_interrupted(
        _request: Request, exc: StreamInterruptedError
    ) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": exc.message})

    @app.exception_handler(LLMProviderError)
    async def _handle_llm(_request: Request, exc: LLMProviderError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": exc.message})

    @app.exception_handler(EmbedProviderError)
    async def _handle_embed(_request: Request, exc: EmbedProviderError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": exc.message})

    @app.exception_handler(VectorStoreError)
    async def _handle_vector(_request: Request, exc: VectorStoreError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": exc.message})
