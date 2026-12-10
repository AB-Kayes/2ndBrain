from __future__ import annotations

from dataclasses import dataclass

from fastapi import Request

from adapters.embed.gemini_adapter import GeminiEmbedAdapter
from adapters.embed.lightweight_adapter import LightweightHashEmbedAdapter
from adapters.embed.sentence_transformer_adapter import SentenceTransformerEmbedAdapter
from adapters.llm.resilient_gateway import (
    ResilientLLMGateway,
    build_adapters_from_settings,
    build_resilient_gateway,
)
from adapters.vector.chroma_adapter import ChromaVectorStore
from application.connection_service import ConnectionService
from application.evaluation_service import EvaluationService
from application.graph_service import GraphService
from application.insight_service import InsightService
from application.rag_service import RAGService
from application.search_service import SearchService
from application.vault_service import VaultService
from config.settings import Settings
from infra.database import Database
from ports.embed_gateway import EmbedGateway
from ports.llm_gateway import LLMGateway
from ports.vector_store import VectorStore


@dataclass
class AppContainer:
    settings: Settings
    db: Database
    embedder: EmbedGateway
    vector_store: VectorStore
    llm_gateway: LLMGateway
    vault_service: VaultService
    search_service: SearchService
    rag_service: RAGService
    connection_service: ConnectionService
    insight_service: InsightService
    graph_service: GraphService
    evaluation_service: EvaluationService
    _uses_custom_llm: bool = False

    def refresh_llm_gateway(self) -> None:
        """Rebuild live provider adapters & clear breaker cooldowns after Settings changes."""
        if isinstance(self.embedder, GeminiEmbedAdapter):
            self.embedder.set_api_key(self.settings.gemini_api_key)
        if self._uses_custom_llm:
            return
        if isinstance(self.llm_gateway, ResilientLLMGateway):
            self.llm_gateway.set_adapters(build_adapters_from_settings(self.settings))
        else:
            new_gateway = build_resilient_gateway(self.settings)
            self.llm_gateway = new_gateway
            self.rag_service.set_llm_gateway(new_gateway)
            self.connection_service.set_llm_gateway(new_gateway)
            self.insight_service.set_llm_gateway(new_gateway)


def build_container(
    settings: Settings,
    *,
    embedder_override: EmbedGateway | None = None,
    vector_store_override: VectorStore | None = None,
    llm_gateway_override: LLMGateway | None = None,
) -> AppContainer:
    db = Database(settings.sqlite_path)
    if embedder_override is not None:
        embedder: EmbedGateway = embedder_override
    elif settings.embedding_provider == "lightweight":
        embedder = LightweightHashEmbedAdapter()
    elif settings.embedding_provider == "gemini":
        embedder = GeminiEmbedAdapter(
            api_key=settings.gemini_api_key,
            model_name=settings.gemini_embedding_model,
            fallback=LightweightHashEmbedAdapter(),
        )
    else:
        embedder = SentenceTransformerEmbedAdapter(
            model_name=settings.embedding_model_name
        )
    vector_store: VectorStore = vector_store_override or ChromaVectorStore(
        chroma_dir=settings.chroma_dir
    )
    llm_gateway: LLMGateway = llm_gateway_override or build_resilient_gateway(settings)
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
    rag_service = RAGService(
        settings=settings,
        db=db,
        embedder=embedder,
        vector_store=vector_store,
        llm_gateway=llm_gateway,
    )
    connection_service = ConnectionService(
        settings=settings,
        db=db,
        vector_store=vector_store,
        llm_gateway=llm_gateway,
    )
    insight_service = InsightService(
        db=db,
        vector_store=vector_store,
        llm_gateway=llm_gateway,
    )
    graph_service = GraphService(
        settings=settings,
        db=db,
        vector_store=vector_store,
    )
    evaluation_service = EvaluationService(
        db=db,
        search_service=search_service,
        rag_service=rag_service,
        connection_service=connection_service,
    )
    return AppContainer(
        settings=settings,
        db=db,
        embedder=embedder,
        vector_store=vector_store,
        llm_gateway=llm_gateway,
        vault_service=vault_service,
        search_service=search_service,
        rag_service=rag_service,
        connection_service=connection_service,
        insight_service=insight_service,
        graph_service=graph_service,
        evaluation_service=evaluation_service,
        _uses_custom_llm=(llm_gateway_override is not None),
    )


def get_container(request: Request) -> AppContainer:
    return request.app.state.container
