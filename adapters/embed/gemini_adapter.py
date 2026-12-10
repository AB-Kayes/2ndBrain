from __future__ import annotations

import asyncio
import math
from typing import Any

import structlog

from domain.errors import EmbedProviderError
from ports.embed_gateway import EmbedGateway

logger = structlog.get_logger(__name__)

_MAX_BATCH_SIZE = 50


def _l2_normalize(values: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in values))
    if norm <= 0.0:
        return values
    return [v / norm for v in values]


class GeminiEmbedAdapter:
    """Lightweight API-based EmbedGateway using google-genai (fits 512 MB RAM)."""

    def __init__(
        self,
        api_key: str,
        model_name: str = "gemini-embedding-001",
        dimensions: int = 384,
        *,
        client: Any | None = None,
        fallback: EmbedGateway | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self._model_name = model_name
        self._dims = dimensions
        self._client = client
        self._fallback = fallback

    @property
    def embedding_dimensions(self) -> int:
        return self._dims

    @property
    def model_name(self) -> str:
        return self._model_name

    def set_api_key(self, api_key: str) -> None:
        cleaned = api_key.strip()
        if cleaned != self._api_key:
            self._api_key = cleaned
            self._client = None

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if not self._api_key:
            raise EmbedProviderError(
                "GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini"
            )
        from google import genai

        self._client = genai.Client(api_key=self._api_key)
        return self._client

    def _encode_batch_sync(self, batch: list[str]) -> list[list[float]]:
        from google.genai import types

        client = self._get_client()
        response = client.models.embed_content(
            model=self._model_name,
            contents=batch,
            config=types.EmbedContentConfig(output_dimensionality=self._dims),
        )
        embeddings = getattr(response, "embeddings", None) or []
        if len(embeddings) != len(batch):
            raise EmbedProviderError(
                f"Gemini returned {len(embeddings)} embeddings for {len(batch)} inputs"
            )
        return [_l2_normalize([float(v) for v in item.values]) for item in embeddings]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            vectors: list[list[float]] = []
            for start in range(0, len(texts), _MAX_BATCH_SIZE):
                batch = texts[start : start + _MAX_BATCH_SIZE]
                vectors.extend(await asyncio.to_thread(self._encode_batch_sync, batch))
            return vectors
        except Exception as exc:
            if self._fallback is not None:
                logger.warning(
                    "embed.gemini_failed_using_fallback",
                    error=str(exc),
                    fallback_model=self._fallback.model_name,
                )
                return await self._fallback.embed_texts(texts)
            if isinstance(exc, EmbedProviderError):
                raise
            raise EmbedProviderError(f"Gemini embedding failed: {exc}") from exc
