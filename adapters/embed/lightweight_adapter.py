from __future__ import annotations

import asyncio
import math

from sklearn.feature_extraction.text import HashingVectorizer

_DEFAULT_DIMS = 384


class LightweightHashEmbedAdapter:
    """Zero-dependency, low-RAM 384-d L2-normalized n-gram hashing embedder."""

    def __init__(self, dimensions: int = _DEFAULT_DIMS) -> None:
        self._dims = dimensions
        self._vectorizer = HashingVectorizer(
            n_features=dimensions,
            analyzer="char_wb",
            ngram_range=(3, 5),
            norm="l2",
            alternate_sign=True,
        )

    @property
    def embedding_dimensions(self) -> int:
        return self._dims

    @property
    def model_name(self) -> str:
        return "lightweight-hash-384"

    def _encode_sync(self, texts: list[str]) -> list[list[float]]:
        matrix = self._vectorizer.transform(texts)
        rows: list[list[float]] = []
        for row in matrix.toarray().tolist():
            norm = math.sqrt(sum(v * v for v in row))
            if norm <= 0.0:
                fallback = [0.0] * self._dims
                fallback[0] = 1.0
                rows.append(fallback)
            else:
                rows.append([float(v / norm) for v in row])
        return rows

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        return await asyncio.to_thread(self._encode_sync, texts)
