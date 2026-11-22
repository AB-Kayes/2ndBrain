from __future__ import annotations

import asyncio
import threading

import structlog

from domain.errors import EmbedProviderError

logger = structlog.get_logger(__name__)


class SentenceTransformerEmbedAdapter:
    """Local sentence-transformers adapter (default: all-MiniLM-L6-v2, 384-d)."""

    def __init__(self, model_name: str = "sentence-transformers/all-MiniLM-L6-v2") -> None:
        self._model_name = model_name
        self._model = None
        self._lock = threading.Lock()
        self._dims = 384

    @property
    def embedding_dimensions(self) -> int:
        return self._dims

    @property
    def model_name(self) -> str:
        return self._model_name

    def _get_model(self):
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is None:
                from sentence_transformers import SentenceTransformer

                logger.info("embed.loading_model", model_name=self._model_name)
                try:
                    model = SentenceTransformer(self._model_name, local_files_only=True)
                except Exception:
                    model = SentenceTransformer(self._model_name, local_files_only=False)
                get_dim = getattr(
                    model, "get_embedding_dimension", model.get_sentence_embedding_dimension
                )
                dims = get_dim()
                if dims:
                    self._dims = int(dims)
                self._model = model
                logger.info(
                    "embed.model_loaded",
                    model_name=self._model_name,
                    dimensions=self._dims,
                )
        return self._model

    async def warmup(self) -> None:
        await asyncio.to_thread(self._get_model)

    def _encode_sync(self, texts: list[str]) -> list[list[float]]:
        model = self._get_model()
        vectors = model.encode(
            texts,
            normalize_embeddings=True,
            show_progress_bar=False,
            convert_to_numpy=True,
        )
        return [[float(x) for x in row] for row in vectors.tolist()]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            return await asyncio.to_thread(self._encode_sync, texts)
        except Exception as exc:
            raise EmbedProviderError(f"Embedding computation failed: {exc}") from exc
