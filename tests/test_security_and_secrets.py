from __future__ import annotations

import logging
from io import StringIO
from pathlib import Path

import structlog
from fastapi.testclient import TestClient

from config.settings import Settings
from infra.logging_config import redact_sensitive_fields
from main import create_app


def _build_test_app(tmp_path: Path, environment: str = "test"):
    settings = Settings(
        environment=environment,
        backend_host="127.0.0.1",
        backend_port=8001,
        frontend_port=3000,
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "test.db",
    )
    app = create_app(
        settings_override=settings,
        reconcile_on_startup=False,
        warm_embedder=False,
        static_export_dir=tmp_path / "no_out",
    )

    @app.post("/api/v1/test-mutation")
    async def _test_mutation() -> dict[str, bool]:
        return {"ok": True}

    return app


def test_allowed_localhost_get_and_valid_frontend_mutation(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res_get = client.get("/health", headers={"Host": "127.0.0.1:8001"})
        assert res_get.status_code == 200
        assert res_get.json()["backend_port"] == 8001

        res_post = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "127.0.0.1:8001",
                "Origin": "http://localhost:3000",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res_post.status_code == 200
        assert res_post.json() == {"ok": True}


def test_foreign_origin_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "127.0.0.1:8001",
                "Origin": "https://evil.example",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res.status_code == 403


def test_invalid_host_header_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.get("/health", headers={"Host": "evil.example:8001"})
        assert res.status_code == 403


def test_missing_origin_on_mutation_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "127.0.0.1:8001",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res.status_code == 403


def test_missing_custom_header_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "127.0.0.1:8001",
                "Origin": "http://localhost:3000",
            },
        )
        assert res.status_code == 403


def test_unauthorized_cors_preflight_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.options(
            "/api/v1/test-mutation",
            headers={
                "Host": "127.0.0.1:8001",
                "Origin": "https://evil.example",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert res.status_code == 403
        assert "access-control-allow-origin" not in {k.lower() for k in res.headers}


def test_dns_rebinding_host_origin_mismatch_rejected(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "test")
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "rebind.evil.local:8001",
                "Origin": "http://localhost:3000",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res.status_code == 403


def test_testserver_host_rejected_outside_test_environment(tmp_path: Path) -> None:
    app = _build_test_app(tmp_path, "development")
    with TestClient(app) as client:
        res = client.get("/health")
        assert res.status_code == 403


def test_logging_redacts_secrets() -> None:
    event = {
        "event": "settings.updated",
        "groq_api_key": "gsk_super_secret_value",
        "nested": {"authorization": "Bearer abc123", "provider": "groq"},
    }
    scrubbed = redact_sensitive_fields(None, "info", event)
    assert scrubbed["groq_api_key"] == "[REDACTED]"
    assert scrubbed["nested"]["authorization"] == "[REDACTED]"
    assert scrubbed["nested"]["provider"] == "groq"

    buf = StringIO()
    handler = logging.StreamHandler(buf)
    root_logger = logging.getLogger("test_redact")
    root_logger.handlers = [handler]
    root_logger.setLevel(logging.INFO)
    structlog.configure(
        processors=[redact_sensitive_fields, structlog.processors.JSONRenderer()],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        cache_logger_on_first_use=False,
    )
    structlog.get_logger("test_redact").info("check", gemini_api_key="AIza_secret")


def test_render_and_extra_allowed_hosts(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("PORT", "10000")
    settings = Settings(
        environment="production",
        backend_host="0.0.0.0",
        backend_port=8001,
        frontend_port=3000,
        render_external_hostname="my-brain.onrender.com",
        extra_allowed_hosts="https://custom.example.com/",
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "test.db",
    )
    app = create_app(
        settings_override=settings,
        reconcile_on_startup=False,
        warm_embedder=False,
        static_export_dir=tmp_path / "no_out",
    )

    @app.post("/api/v1/test-mutation")
    async def _test_mutation() -> dict[str, bool]:
        return {"ok": True}

    with TestClient(app) as client:
        assert client.get("/health", headers={"Host": "my-brain.onrender.com"}).status_code == 200
        assert client.get("/health", headers={"Host": "127.0.0.1:10000"}).status_code == 200
        assert client.get("/health", headers={"Host": "evil.onrender.com"}).status_code == 403

        res = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "my-brain.onrender.com",
                "Origin": "https://my-brain.onrender.com",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res.status_code == 200

        res_custom = client.post(
            "/api/v1/test-mutation",
            headers={
                "Host": "custom.example.com",
                "Origin": "https://custom.example.com",
                "X-SecondBrain-Request": "1",
            },
        )
        assert res_custom.status_code == 200
