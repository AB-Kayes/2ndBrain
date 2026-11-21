from __future__ import annotations

from urllib.parse import urlparse

from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from config.settings import Settings

_MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


def _extract_origin(request: Request) -> str:
    origin = request.headers.get("origin", "").strip()
    if origin:
        return origin.rstrip("/")
    referer = request.headers.get("referer", "").strip()
    if not referer:
        return ""
    parsed = urlparse(referer)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return ""


class LocalhostSecurityMiddleware(BaseHTTPMiddleware):
    """Enforces strict localhost Host/Origin validation and custom-header CSRF protection."""

    def __init__(self, app, settings: Settings) -> None:
        super().__init__(app)
        self._settings = settings
        self._allowed_hosts = settings.allowed_hosts
        self._allowed_origins = frozenset(settings.allowed_origins)

    async def dispatch(self, request: Request, call_next) -> Response:
        host = request.headers.get("host", "").strip().lower()
        if not host or host not in self._allowed_hosts:
            return JSONResponse(
                status_code=403,
                content={"detail": "Forbidden: invalid Host header"},
            )

        origin_header = request.headers.get("origin", "").strip().rstrip("/")
        if origin_header and origin_header not in self._allowed_origins:
            return JSONResponse(
                status_code=403,
                content={"detail": "Forbidden: origin not allowed"},
            )

        if request.method.upper() == "OPTIONS" and origin_header not in self._allowed_origins:
            return JSONResponse(
                status_code=403,
                content={"detail": "Forbidden: CORS preflight denied"},
            )

        if (
            request.url.path.startswith("/api/")
            and request.method.upper() in _MUTATING_METHODS
        ):
            effective_origin = _extract_origin(request)
            if not effective_origin or effective_origin not in self._allowed_origins:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Forbidden: missing or invalid Origin on mutation"},
                )
            if request.headers.get("x-secondbrain-request", "").strip() != "1":
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Forbidden: missing X-SecondBrain-Request header"},
                )

        return await call_next(request)
