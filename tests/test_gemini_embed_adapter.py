from __future__ import annotations

import math
from pathlib import Path
from types import SimpleNamespace

import pytest

from adapters.embed.gemini_adapter import GeminiEmbedAdapter
from adapters.embed.lightweight_adapter import LightweightHashEmbedAdapter
from api.dependencies import build_container
from config.settings import Settings
from domain.errors import EmbedProviderError


class _FakeModels:
    def __init__(self) -> None:
        self.calls: list[tuple[str, list[str], int]] = []

    def embed_content(self, *, model: str, contents: list[str], config) -> SimpleNamespace:
        self.calls.append((model, list(contents), config.output_dimensionality))
        return SimpleNamespace(
            embeddings=[SimpleNamespace(values=[3.0, 4.0]) for _ in contents]
        )


class _FakeClient:
    def __init__(self) -> None:
        self.models = _FakeModels()


@pytest.mark.asyncio
async def test_gemini_embed_adapter_normalizes_and_batches() -> None:
    fake_client = _FakeClient()
    adapter = GeminiEmbedAdapter(
        api_key="test-key",
        model_name="gemini-embedding-001",
        dimensions=384,
        client=fake_client,
    )

    assert await adapter.embed_texts([]) == []

    texts = [f"note {i}" for i in range(55)]
    vectors = await adapter.embed_texts(texts)

    assert len(vectors) == 55
    assert len(fake_client.models.calls) == 2
    assert len(fake_client.models.calls[0][1]) == 50
    assert len(fake_client.models.calls[1][1]) == 5
    assert fake_client.models.calls[0][2] == 384

    # [3.0, 4.0] L2-normalized -> [0.6, 0.8]
    assert math.isclose(vectors[0][0], 0.6, rel_tol=1e-6)
    assert math.isclose(vectors[0][1], 0.8, rel_tol=1e-6)


@pytest.mark.asyncio
async def test_gemini_embed_adapter_requires_api_key() -> None:
    adapter = GeminiEmbedAdapter(api_key="")
    with pytest.raises(EmbedProviderError, match="GEMINI_API_KEY"):
        await adapter.embed_texts(["hello"])


def test_build_container_selects_gemini_embedder(tmp_path: Path) -> None:
    settings = Settings(
        environment="test",
        embedding_provider="gemini",
        gemini_api_key="AIza_dummy",
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "test.db",
    )
    container = build_container(settings)
    assert isinstance(container.embedder, GeminiEmbedAdapter)
    assert container.embedder.model_name == "gemini-embedding-001"


@pytest.mark.asyncio
async def test_lightweight_hash_embedder_and_gemini_fallback() -> None:
    fallback = LightweightHashEmbedAdapter()
    vecs = await fallback.embed_texts(["Distributed systems Raft consensus", "   "])
    assert len(vecs) == 2
    assert len(vecs[0]) == 384
    assert math.isclose(math.sqrt(sum(v * v for v in vecs[0])), 1.0, rel_tol=1e-6)
    assert math.isclose(math.sqrt(sum(v * v for v in vecs[1])), 1.0, rel_tol=1e-6)

    # GeminiEmbedAdapter with missing key falls back cleanly when fallback is wired
    adapter = GeminiEmbedAdapter(api_key="", fallback=fallback)
    fallback_vecs = await adapter.embed_texts(["hello world"])
    assert len(fallback_vecs) == 1
    assert len(fallback_vecs[0]) == 384
