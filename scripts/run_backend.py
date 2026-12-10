from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import uvicorn

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from config.settings import get_settings  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Run AI Second Brain FastAPI server")
    parser.add_argument("--reload", action="store_true", help="Enable dev auto-reload")
    args = parser.parse_args()

    settings = get_settings()
    env_port = os.environ.get("PORT", "").strip()
    port = int(env_port) if env_port.isdigit() else settings.backend_port
    uvicorn_kwargs: dict = {
        "app": "main:app",
        "host": settings.backend_host,
        "port": port,
    }
    if args.reload:
        uvicorn_kwargs.update(
            {
                "reload": True,
                "reload_dirs": [str(ROOT_DIR)],
                "reload_includes": ["*.py"],
                "reload_excludes": [
                    ".venv",
                    ".venv/*",
                    "node_modules",
                    "node_modules/*",
                    ".next",
                    ".next/*",
                    "out",
                    "out/*",
                    "src",
                    "src/*",
                    "data",
                    "data/*",
                ],
            }
        )

    uvicorn.run(**uvicorn_kwargs)


if __name__ == "__main__":
    main()
