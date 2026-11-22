from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Literal

ProviderName = Literal["groq", "gemini", "ollama"]
ModelTier = Literal["production", "experimental"]


@dataclass(frozen=True)
class ModelSpec:
    """Declarative capability specification for each supported LLM model."""

    provider: ProviderName
    model_id: str
    display_name: str
    tier: ModelTier
    priority: int
    is_local: bool
    context_window_tokens: int
    max_output_tokens: int
    supports_streaming: bool = True
    supports_json_mode: bool = True
    supports_temperature: bool = True
    supports_reasoning_effort: bool = False
    supports_thinking_level: bool = False
    notes: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


# Verified model catalog separating production defaults from opt-in experimental models.
# Legacy retired models (e.g., llama-3.1-8b-instant, llama-3.3-70b-versatile) are excluded.
MODEL_REGISTRY: tuple[ModelSpec, ...] = (
    # Groq Production Chain
    ModelSpec(
        provider="groq",
        model_id="openai/gpt-oss-20b",
        display_name="GPT-OSS 20B (Groq)",
        tier="production",
        priority=1,
        is_local=False,
        context_window_tokens=131_072,
        max_output_tokens=4096,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=True,
        supports_reasoning_effort=True,
        notes="Fast production default for grounded RAG and note synthesis.",
    ),
    ModelSpec(
        provider="groq",
        model_id="openai/gpt-oss-120b",
        display_name="GPT-OSS 120B (Groq)",
        tier="production",
        priority=2,
        is_local=False,
        context_window_tokens=131_072,
        max_output_tokens=4096,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=True,
        supports_reasoning_effort=True,
        notes="Higher-capacity Groq production fallback for complex multi-note synthesis.",
    ),
    # Groq Experimental (Opt-in Only)
    ModelSpec(
        provider="groq",
        model_id="qwen/qwen3.8-27b",
        display_name="Qwen 3.8 27B (Groq Experimental)",
        tier="experimental",
        priority=10,
        is_local=False,
        context_window_tokens=131_072,
        max_output_tokens=4096,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=True,
        supports_reasoning_effort=True,
        notes="Experimental opt-in model; never enrolled automatically in production fallback.",
    ),
    # Gemini Developer API (google-genai) — Gemini 3.x deprecates legacy temperature/top_p/top_k
    ModelSpec(
        provider="gemini",
        model_id="gemini-3.5-flash-lite",
        display_name="Gemini 3.5 Flash-Lite",
        tier="production",
        priority=1,
        is_local=False,
        context_window_tokens=1_048_576,
        max_output_tokens=4096,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=False,
        supports_thinking_level=True,
        notes=(
            "Low-latency Gemini Developer API production fallback "
            "(omits legacy sampling params)."
        ),
    ),
    ModelSpec(
        provider="gemini",
        model_id="gemini-3.8-flash",
        display_name="Gemini 3.8 Flash",
        tier="production",
        priority=2,
        is_local=False,
        context_window_tokens=1_048_576,
        max_output_tokens=8192,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=False,
        supports_thinking_level=True,
        notes="High-capability Gemini 3.x production model (omits legacy sampling params).",
    ),
    ModelSpec(
        provider="gemini",
        model_id="gemini-3.6-flash",
        display_name="Gemini 3.6 Flash",
        tier="production",
        priority=3,
        is_local=False,
        context_window_tokens=1_048_576,
        max_output_tokens=8192,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=False,
        supports_thinking_level=True,
        notes="Balanced Gemini 3.x fallback model (omits legacy sampling params).",
    ),
    # Local Private Ollama
    ModelSpec(
        provider="ollama",
        model_id="llama3.1:8b",
        display_name="Llama 3.1 8B (Local Ollama)",
        tier="production",
        priority=1,
        is_local=True,
        context_window_tokens=131_072,
        max_output_tokens=2048,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=True,
        notes="100% local private inference via Ollama; zero note text leaves this machine.",
    ),
)

_REGISTRY_BY_KEY: dict[tuple[str, str], ModelSpec] = {
    (spec.provider, spec.model_id): spec for spec in MODEL_REGISTRY
}


def get_model_spec(provider: ProviderName, model_id: str) -> ModelSpec:
    """Look up declarative capability flags for a model, falling back safely for custom IDs."""
    key = (provider, model_id.strip())
    if key in _REGISTRY_BY_KEY:
        return _REGISTRY_BY_KEY[key]

    # Conservative fallback for user-supplied custom model IDs
    is_gemini_3x = provider == "gemini" and model_id.strip().startswith("gemini-3")
    return ModelSpec(
        provider=provider,
        model_id=model_id.strip(),
        display_name=f"{model_id.strip()} (Custom {provider.title()})",
        tier="experimental",
        priority=99,
        is_local=(provider == "ollama"),
        context_window_tokens=131_072,
        max_output_tokens=4096,
        supports_streaming=True,
        supports_json_mode=True,
        supports_temperature=not is_gemini_3x,
        supports_reasoning_effort=False,
        supports_thinking_level=is_gemini_3x,
        notes="Custom user-specified model identifier.",
    )


def list_models(
    *,
    provider: ProviderName | None = None,
    include_experimental: bool = False,
) -> list[ModelSpec]:
    """Return registry entries sorted by provider priority."""
    results: list[ModelSpec] = []
    for spec in MODEL_REGISTRY:
        if provider is not None and spec.provider != provider:
            continue
        if not include_experimental and spec.tier != "production":
            continue
        results.append(spec)
    return sorted(results, key=lambda s: (s.provider, s.priority, s.model_id))


def get_provider_fallback_chain(
    provider: ProviderName,
    selected_model: str,
    *,
    include_experimental: bool = False,
) -> list[ModelSpec]:
    """Return selected model first, followed by remaining production models for that provider."""
    chain: list[ModelSpec] = []
    seen: set[str] = set()

    primary_spec = get_model_spec(provider, selected_model)
    # Only honor experimental selection if explicitly selected (or opted in)
    if primary_spec.tier == "production" or include_experimental or selected_model:
        chain.append(primary_spec)
        seen.add(primary_spec.model_id)

    for spec in list_models(provider=provider, include_experimental=False):
        if spec.model_id not in seen:
            chain.append(spec)
            seen.add(spec.model_id)

    return chain
