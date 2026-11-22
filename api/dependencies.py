from __future__ import annotations

from dataclasses import dataclass

from fastapi import Request

from adapters.embed.sentence_transformer_adapter import SentenceTransformerEmbedAdapter
from adapters.vector.chroma_adapter import ChromaVectorStore
from application.search_service import SearchService
from application.vault_service import VaultService
from config.settings import Settings
from infra.database import Database
from ports.embed_gateway import EmbedGateway
from ports.vector_store import VectorStore


@dataclass
class AppContainer:
    settings: Settings
    db: Database
    embedder: EmbedGateway
    vector_store: VectorStore
    vault_service: VaultService
    search_service: SearchService


def build_container(
    settings: Settings,
    *,
    embedder_override: EmbedGateway | None = None,
    vector_store_override: VectorStore | None = None,
) -> AppContainer:
    db = Database(settings.sqlite_path)
    embedder: EmbedGateway = embedder_override or SentenceTransformerEmbedAdapter(
        model_name=settings.embedding_model_name
    )
    vector_store: VectorStore = vector_store_override or ChromaVectorStore(
        chroma_dir=settings.chroma_dir
    )
    vault_service = VaultService(
        settings=settings,
        db=db,
        embedder=embedder,
        vector_store=vector_store,
    )
    search_service = SearchService(
        db=db,
        embedder=embedder,
        vector_store=vector_store,
    )
    return AppContainer(
        settings=settings,
        db=db,
        embedder=embedder,
        vector_store=vector_store,
        vault_service=vault_service,
        search_service=search_service,
    )


def get_container(request: Request) -> AppContainer:
    return request.app.state.container
