from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Unified application settings loaded strictly from root .env and environment."""

    app_name: str = "AI Second Brain"
    environment: Literal["development", "production", "test"] = "development"
    log_level: str = "INFO"

    # Standardized network bindings shared across backend and Next.js proxy
    backend_host: str = "127.0.0.1"
    backend_port: int = Field(default=8001, ge=1024, le=65535)
    frontend_port: int = Field(default=3000, ge=1024, le=65535)

    # Local storage roots (excluded from frontend watchers & git)
    env_file_path: Path = Path(".env")
    data_dir: Path = Path("data")
    vault_dir: Path = Path("data/vault")
    chroma_dir: Path = Path("data/chroma")
    sqlite_path: Path = Path("data/second_brain.db")
    runtime_settings_path: Path = Path("data/settings.json")

    # Privacy & Obsidian sync controls
    privacy_mode: Literal["cloud_allowed", "local_only"] = "cloud_allowed"
    allow_experimental_models: bool = False
    allowed_obsidian_roots: str = ""
    max_sync_files: int = Field(default=1000, ge=1, le=20000)
    max_file_size_bytes: int = Field(default=10_485_760, ge=1024, le=104_857_600)

    # LLM Gateway configuration (secrets reside strictly in .env)
    primary_llm_provider: Literal["groq", "gemini", "ollama"] = "groq"
    fallback_llm_provider: Literal["groq", "gemini", "ollama"] = "gemini"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "llama3.1:8b"

    # Embeddings & retrieval thresholds
    embedding_model_name: str = "sentence-transformers/all-MiniLM-L6-v2"
    chunk_size_chars: int = Field(default=900, ge=200, le=4000)
    chunk_overlap_chars: int = Field(default=150, ge=0, le=1000)
    min_rag_similarity: float = Field(default=0.25, ge=0.0, le=1.0)
    connection_similarity_threshold: float = Field(default=0.42, ge=0.0, le=1.0)

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def allowed_hosts(self) -> frozenset[str]:
        hosts = {
            f"127.0.0.1:{self.backend_port}",
            f"localhost:{self.backend_port}",
            f"127.0.0.1:{self.frontend_port}",
            f"localhost:{self.frontend_port}",
        }
        if self.environment == "test":
            hosts.add("testserver")
        return frozenset(hosts)

    @property
    def allowed_origins(self) -> list[str]:
        return [
            f"http://localhost:{self.frontend_port}",
            f"http://127.0.0.1:{self.frontend_port}",
            f"http://localhost:{self.backend_port}",
            f"http://127.0.0.1:{self.backend_port}",
        ]

    @property
    def parsed_obsidian_roots(self) -> list[Path]:
        if not self.allowed_obsidian_roots.strip():
            return []
        roots: list[Path] = []
        for raw in self.allowed_obsidian_roots.split(","):
            cleaned = raw.strip()
            if cleaned:
                roots.append(Path(cleaned).resolve())
        return roots


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
