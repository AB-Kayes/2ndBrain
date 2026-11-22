from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from config.settings import Settings
from main import create_app

AUTH_HEADERS = {
    "Origin": "http://localhost:8001",
    "X-SecondBrain-Request": "1",
}

EXPECTED_STATIC_ROUTES = [
    "/",
    "/?note=abc-123&chunk=2",
    "/ask",
    "/ask/",
    "/ask?note=abc-123",
    "/discover",
    "/discover?tab=insights",
    "/graph",
    "/evaluation",
]

DELETED_LEGACY_ROUTES = [
    "/notes",
    "/search",
    "/connections",
    "/insights",
    "/settings",
]


def _make_settings(tmp_path: Path) -> Settings:
    env_file = tmp_path / ".env"
    env_file.write_text("BACKEND_PORT=8001\nGROQ_API_KEY=secret_do_not_leak\n", encoding="utf-8")
    return Settings(
        environment="test",
        env_file_path=env_file,
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "second_brain.db",
        runtime_settings_path=tmp_path / "data" / "settings.json",
    )


def _ensure_export_dir(tmp_path: Path) -> Path:
    """Use the real built `out/` directory if available, else create a faithful mock export."""
    real_out = Path("out")
    if real_out.is_dir() and (real_out / "index.html").is_file():
        return real_out

    mock_out = tmp_path / "out"
    (mock_out / "_next" / "static" / "chunks").mkdir(parents=True, exist_ok=True)
    (mock_out / "_next" / "static" / "chunks" / "app.js").write_text(
        "console.log('second-brain');", encoding="utf-8"
    )
    (mock_out / "index.html").write_text("<!doctype html><html><body>Home</body></html>")
    (mock_out / "404.html").write_text("<!doctype html><html><body>Custom 404</body></html>")
    pages = (
        "ask",
        "discover",
        "graph",
        "evaluation",
    )
    for page in pages:
        pdir = mock_out / page
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "index.html").write_text(
            f"<!doctype html><html><body>{page}</body></html>", encoding="utf-8"
        )
        (pdir / "index.txt").write_text("0:{}\n", encoding="utf-8")
    return mock_out


def test_static_export_route_matrix_api_precedence_and_traversal_guards(tmp_path: Path) -> None:
    export_dir = _ensure_export_dir(tmp_path)
    app = create_app(
        settings_override=_make_settings(tmp_path),
        reconcile_on_startup=False,
        warm_embedder=False,
        static_export_dir=export_dir,
    )

    with TestClient(app) as client:
        # 1. Every frontend route (including query params & trailing slashes) serves HTML 200
        for route in EXPECTED_STATIC_ROUTES:
            resp = client.get(route)
            assert resp.status_code == 200, f"Route failed: {route}"
            assert "text/html" in resp.headers.get("content-type", "")

        # 2. Next.js App Router client RSC payload (.txt) serves cleanly
        rsc_resp = client.get("/ask/index.txt")
        assert rsc_resp.status_code == 200

        # 2b. Consolidated/removed legacy routes return HTTP 404 (custom 404.html)
        for legacy in DELETED_LEGACY_ROUTES:
            legacy_resp = client.get(legacy)
            assert legacy_resp.status_code == 404, f"Legacy route still exists: {legacy}"

        # 3. Real built /_next/static/* asset serves 200; missing /_next asset returns 404
        chunk_files = list((export_dir / "_next" / "static").rglob("*.js"))
        assert len(chunk_files) > 0
        rel_chunk = chunk_files[0].relative_to(export_dir).as_posix()
        asset_resp = client.get(f"/{rel_chunk}")
        assert asset_resp.status_code == 200
        assert "javascript" in asset_resp.headers.get("content-type", "")

        missing_asset = client.get("/_next/static/chunks/does-not-exist-999.js")
        assert missing_asset.status_code == 404

        # 4. Live API endpoints & /health continue to work cleanly alongside static export
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        # 5. Unknown /api/* routes MUST return JSON 404 (NEVER HTML!)
        for method in ("GET", "POST"):
            api_404 = client.request(
                method,
                "/api/v1/does-not-exist",
                headers=AUTH_HEADERS if method == "POST" else None,
            )
            assert api_404.status_code == 404
            assert "application/json" in api_404.headers.get("content-type", "")
            assert "detail" in api_404.json()

        # 6. Unknown UI page returns HTTP 404 serving exported 404.html
        unknown_page = client.get("/totally-nonexistent-page-xyz")
        assert unknown_page.status_code == 404
        assert "text/html" in unknown_page.headers.get("content-type", "")

        # 7. Path traversal probes NEVER escape out/ or leak .env / pyproject.toml
        traversal_probes = [
            "/%2e%2e/.env",
            "/%2e%2e/pyproject.toml",
            "/ask/%2e%2e/%2e%2e/.env",
            "/..%5c.env",
        ]
        for probe in traversal_probes:
            res = client.get(probe)
            assert res.status_code in (400, 404), (
                f"Unexpected status for {probe}: {res.status_code}"
            )
            assert "secret_do_not_leak" not in res.text
            assert "ai-second-brain" not in res.text or "text/html" in res.headers.get(
                "content-type", ""
            )


@pytest.mark.parametrize("bad_asset", ["/missing.png", "/scripts/secret.py"])
def test_missing_file_extensions_return_404_not_index_html(
    tmp_path: Path, bad_asset: str
) -> None:
    export_dir = _ensure_export_dir(tmp_path)
    app = create_app(
        settings_override=_make_settings(tmp_path),
        reconcile_on_startup=False,
        warm_embedder=False,
        static_export_dir=export_dir,
    )
    with TestClient(app) as client:
        res = client.get(bad_asset)
        assert res.status_code == 404
