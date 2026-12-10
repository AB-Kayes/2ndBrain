export type PrivacyMode = "cloud_allowed" | "local_only";
export type ProviderName = "groq" | "gemini" | "ollama";
export type IndexStatus = "pending" | "indexing" | "indexed" | "failed" | "deleting";
export type SyncStatus =
  | "managed_only"
  | "synced"
  | "local_modified"
  | "conflict"
  | "source_missing";
export type ConflictResolution =
  | "keep_managed"
  | "overwrite_with_source"
  | "keep_both";

export interface HealthPayload {
  status: string;
  app: string;
  environment: string;
  backend_port: number;
  privacy_mode: PrivacyMode;
  version: string;
}

export interface SystemStatsPayload {
  total_notes: number;
  indexed_notes: number;
  pending_notes: number;
  failed_notes: number;
  conflict_notes: number;
  source_missing_notes: number;
  total_chunks: number;
  total_words: number;
  total_tags: number;
  total_wikilinks: number;
  chroma_chunks: number;
  vector_chunk_count: number;
  embedding_model: string;
  embedding_dimensions: number;
  privacy_mode: PrivacyMode;
  backend_port: number;
  obsidian_roots_configured: boolean;
}

export interface NoteSummary {
  id: string;
  slug: string;
  title: string;
  relative_path: string;
  file_type: "md" | "pdf" | "txt";
  word_count: number;
  char_count: number;
  chunk_count: number;
  index_status: IndexStatus;
  sync_status: SyncStatus;
  last_index_error: string | null;
  warnings: string[];
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface NotesListResponse {
  total: number;
  limit: number;
  offset: number;
  items: NoteSummary[];
}

export interface OutgoingLink {
  target_title: string;
  alias: string | null;
  heading: string | null;
  resolved_note_id: string | null;
  resolved_title: string | null;
}

export interface BacklinkItem {
  note_id: string;
  title: string;
  relative_path: string;
}

export interface NoteChunkMeta {
  chunk_id: string;
  chunk_index: number;
  heading_path: string;
  start_char: number;
  end_char: number;
  page_number: number | null;
  text: string;
}

export interface NoteDetail extends NoteSummary {
  source_origin_path: string | null;
  raw_content: string;
  frontmatter: Record<string, unknown>;
  content_hash: string;
  indexed_hash: string | null;
  source_hash: string | null;
  last_imported_hash: string | null;
  managed_hash: string;
  outgoing_links: OutgoingLink[];
  backlinks: BacklinkItem[];
  chunks: NoteChunkMeta[];
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface UploadIngestResult {
  imported_count: number;
  skipped_count: number;
  imported: Array<{
    id: string;
    title: string;
    relative_path: string;
    index_status: IndexStatus;
    warnings: string[];
  }>;
  skipped: Array<{ path: string; reason: string }>;
}

export interface SyncPreviewItem {
  relative_path: string;
  source_origin_path: string;
  action:
    | "new"
    | "update"
    | "unchanged"
    | "local_preserved"
    | "conflict"
    | "source_missing"
    | "skipped";
  note_id: string | null;
  source_hash: string | null;
  last_imported_hash: string | null;
  managed_hash: string | null;
  reason: string | null;
}

export interface SyncPreviewResponse {
  preview_token: string;
  source_path: string;
  vault_name: string;
  items: SyncPreviewItem[];
  counts: Record<string, number>;
  expires_at: string;
}

export interface SyncCommitResponse {
  source_path: string;
  vault_name: string;
  summary: Record<string, number>;
  unresolved_conflicts: Array<{
    note_id: string;
    relative_path: string;
    source_hash: string;
    managed_hash: string;
  }>;
}

export interface ReconcileReport {
  registered_orphan_files: number;
  missing_managed_files: number;
  reindexed_notes: number;
  failed_notes: number;
  completed_deletes: number;
  purged_orphan_chunks: number;
  purged_orphan_centroids: number;
}

export interface SearchHit {
  note_id: string;
  title: string;
  relative_path: string;
  file_type: string;
  score: number;
  snippet: string;
  chunk_index: number | null;
  heading_path: string;
  tags: string[];
  engine: "semantic" | "keyword";
}

export interface SearchEngineResult {
  query: string;
  engine: "semantic" | "keyword";
  hits: SearchHit[];
  latency_ms: number;
}

export interface SearchCompareResponse {
  query: string;
  semantic: SearchEngineResult;
  keyword: SearchEngineResult;
  overlap_note_ids: string[];
  semantic_only_note_ids: string[];
  keyword_only_note_ids: string[];
}

export interface CitationItem {
  index: number;
  note_id: string;
  title: string;
  relative_path: string;
  chunk_id: string;
  chunk_index: number;
  heading_path: string;
  page_number: number | null;
  score: number;
  snippet: string;
}

export interface RAGAnswerResponse {
  question_id: string | null;
  question: string;
  answer: string;
  grounded: boolean;
  refused: boolean;
  refusal_reason: string | null;
  citations: CitationItem[];
  cited_indices: number[];
  provider_used: string;
  model_used: string;
  is_local_only: boolean;
  latency_ms: number;
  retrieval_latency_ms: number;
  created_at: string;
  session_id?: string | null;
}

export interface RAGStreamErrorPayload {
  code: "stream_interrupted" | "local_private_unavailable" | "llm_error";
  detail: string;
  provider_used?: string;
  model_used?: string;
  partial_answer?: string;
}

export interface PublicSettingsPayload {
  privacy_mode: PrivacyMode;
  allow_experimental_models: boolean;
  primary_llm_provider: ProviderName;
  fallback_llm_provider: ProviderName;
  groq_model: string;
  gemini_model: string;
  ollama_base_url: string;
  ollama_model: string;
  embedding_model_name: string;
  chunk_size_chars: number;
  chunk_overlap_chars: number;
  min_rag_similarity: number;
  connection_similarity_threshold: number;
  backend_host: string;
  backend_port: number;
  frontend_port: number;
  environment: string;
  groq_api_key_configured: boolean;
  gemini_api_key_configured: boolean;
  allowed_obsidian_roots_configured: boolean;
  obsidian_roots_count: number;
}

export interface ModelSpecPayload {
  provider: ProviderName;
  model_id: string;
  display_name: string;
  tier: "production" | "experimental";
  priority: number;
  is_local: boolean;
  context_window_tokens: number;
  max_output_tokens: number;
  supports_streaming: boolean;
  supports_json_mode: boolean;
  supports_temperature: boolean;
  supports_reasoning_effort: boolean;
  supports_thinking_level: boolean;
  notes: string;
}

export interface ModelsRegistryResponse {
  privacy_mode: PrivacyMode;
  primary_llm_provider: ProviderName;
  fallback_llm_provider: ProviderName;
  allow_experimental_models: boolean;
  active_models: Record<ProviderName, ModelSpecPayload>;
  models: ModelSpecPayload[];
  probe_live: boolean;
  ollama_reachable: boolean | null;
  live_available: Record<ProviderName, string[]> | null;
}

export interface TestLLMResponse {
  ok: boolean;
  provider_used: string;
  model_used: string;
  is_local_only: boolean;
  latency_ms: number;
  reply_preview: string;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function notifyVaultUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("secondbrain:vault-updated"));
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);

  if (MUTATION_METHODS.has(method)) {
    headers.set("X-SecondBrain-Request", "1");
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(endpoint, {
    ...options,
    method,
    headers,
  });

  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const errJson = (await response.json()) as { detail?: string };
      if (errJson.detail) {
        message = errJson.detail;
      }
    } catch {
      // Ignore unparseable body
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

// ── Health & Telemetry ────────────────────────────────────────────────────────
export function getBackendHealth(): Promise<HealthPayload> {
  return apiRequest<HealthPayload>("/health");
}

export function getSystemStats(): Promise<SystemStatsPayload> {
  return apiRequest<SystemStatsPayload>("/api/v1/stats");
}

// ── Notes & Vault Sync ────────────────────────────────────────────────────────
export function listNotes(params?: {
  q?: string;
  tag?: string;
  file_type?: string;
  sync_status?: string;
  index_status?: string;
  limit?: number;
  offset?: number;
}): Promise<NotesListResponse> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.tag) sp.set("tag", params.tag);
  if (params?.file_type) sp.set("file_type", params.file_type);
  if (params?.sync_status) sp.set("sync_status", params.sync_status);
  if (params?.index_status) sp.set("index_status", params.index_status);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return apiRequest<NotesListResponse>(`/api/v1/notes${qs ? `?${qs}` : ""}`);
}

export function listTags(): Promise<{ tags: TagCount[] }> {
  return apiRequest<{ tags: TagCount[] }>("/api/v1/notes/tags");
}

export function getNoteDetail(noteId: string): Promise<NoteDetail> {
  return apiRequest<NoteDetail>(`/api/v1/notes/${encodeURIComponent(noteId)}`);
}

export async function createNote(payload: {
  title: string;
  content: string;
  folder?: string;
  tags?: string[];
}): Promise<NoteDetail> {
  const res = await apiRequest<NoteDetail>("/api/v1/notes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  notifyVaultUpdated();
  return res;
}

export async function updateNote(
  noteId: string,
  payload: { content: string; title?: string }
): Promise<NoteDetail> {
  const res = await apiRequest<NoteDetail>(`/api/v1/notes/${encodeURIComponent(noteId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  notifyVaultUpdated();
  return res;
}

export async function deleteNote(noteId: string): Promise<{ deleted: boolean; id: string }> {
  const res = await apiRequest<{ deleted: boolean; id: string }>(
    `/api/v1/notes/${encodeURIComponent(noteId)}`,
    { method: "DELETE" }
  );
  notifyVaultUpdated();
  return res;
}

export async function reindexNote(noteId: string): Promise<NoteDetail> {
  const res = await apiRequest<NoteDetail>(
    `/api/v1/notes/${encodeURIComponent(noteId)}/reindex`,
    { method: "POST" }
  );
  notifyVaultUpdated();
  return res;
}

export async function reconcileIndex(): Promise<ReconcileReport> {
  const res = await apiRequest<ReconcileReport>("/api/v1/notes/reconcile", {
    method: "POST",
  });
  notifyVaultUpdated();
  return res;
}

export async function ingestUploadFiles(
  files: File[],
  folder = "uploads"
): Promise<UploadIngestResult> {
  const form = new FormData();
  form.append("folder", folder);
  for (const file of files) {
    form.append("files", file);
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    form.append("relative_paths", rel);
  }
  const res = await apiRequest<UploadIngestResult>("/api/v1/notes/ingest/upload", {
    method: "POST",
    body: form,
  });
  notifyVaultUpdated();
  return res;
}

export async function ingestTextNote(payload: {
  title: string;
  content: string;
  folder?: string;
  tags?: string[];
}): Promise<NoteDetail> {
  const res = await apiRequest<NoteDetail>("/api/v1/notes/ingest/text", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  notifyVaultUpdated();
  return res;
}

export function previewObsidianSync(sourcePath: string): Promise<SyncPreviewResponse> {
  return apiRequest<SyncPreviewResponse>("/api/v1/notes/ingest/obsidian-path/preview", {
    method: "POST",
    body: JSON.stringify({ source_path: sourcePath }),
  });
}

export async function commitObsidianSync(payload: {
  preview_token: string;
  confirmed: boolean;
  conflict_resolutions: Record<string, ConflictResolution>;
  default_conflict_strategy?: ConflictResolution;
}): Promise<SyncCommitResponse> {
  const res = await apiRequest<SyncCommitResponse>("/api/v1/notes/ingest/obsidian-path", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  notifyVaultUpdated();
  return res;
}

// ── Search ────────────────────────────────────────────────────────────────────
export function semanticSearch(payload: {
  query: string;
  top_k?: number;
  tag?: string | null;
  file_type?: string | null;
}): Promise<SearchEngineResult> {
  return apiRequest<SearchEngineResult>("/api/v1/search/semantic", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function keywordSearch(payload: {
  query: string;
  top_k?: number;
  tag?: string | null;
  file_type?: string | null;
}): Promise<SearchEngineResult> {
  return apiRequest<SearchEngineResult>("/api/v1/search/keyword", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function compareSearch(payload: {
  query: string;
  top_k?: number;
  tag?: string | null;
  file_type?: string | null;
}): Promise<SearchCompareResponse> {
  return apiRequest<SearchCompareResponse>("/api/v1/search/compare", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ── RAG & Streaming ───────────────────────────────────────────────────────────
export function askRag(payload: {
  question: string;
  top_k?: number;
  tag?: string | null;
  note_ids?: string[] | null;
  save_history?: boolean;
}): Promise<RAGAnswerResponse> {
  return apiRequest<RAGAnswerResponse>("/api/v1/rag/ask", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function streamRagAsk(
  payload: {
    question: string;
    top_k?: number;
    tag?: string | null;
    note_ids?: string[] | null;
    save_history?: boolean;
    session_id?: string | null;
  },
  handlers: {
    onCitations?: (data: {
      citations: CitationItem[];
      retrieval_latency_ms: number;
      refused: boolean;
      refusal_reason: string | null;
    }) => void;
    onToken?: (data: {
      delta: string;
      provider_used: string;
      model_used: string;
      is_local_only: boolean;
    }) => void;
    onDone?: (data: RAGAnswerResponse) => void;
    onError?: (data: RAGStreamErrorPayload) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch("/api/v1/rag/ask/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-SecondBrain-Request": "1",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const err = (await response.json()) as { detail?: string };
      if (err.detail) detail = err.detail;
    } catch {
      // Ignore unparseable error body
    }
    throw new Error(detail);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body unavailable.");
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let receivedTerminalEvent = false;
  let partialText = "";

  const processEventBlock = (block: string) => {
    let eventName = "";
    const dataLines: string[] = [];
    for (const rawLine of block.split(/\r?\n/)) {
      if (rawLine.startsWith("event:")) {
        eventName = rawLine.slice(6).trim();
      } else if (rawLine.startsWith("data:")) {
        dataLines.push(rawLine.slice(5).trim());
      }
    }
    if (!eventName || dataLines.length === 0) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      return;
    }
    if (eventName === "citations") {
      handlers.onCitations?.(
        parsed as {
          citations: CitationItem[];
          retrieval_latency_ms: number;
          refused: boolean;
          refusal_reason: string | null;
        }
      );
    } else if (eventName === "token") {
      const tok = parsed as {
        delta: string;
        provider_used: string;
        model_used: string;
        is_local_only: boolean;
      };
      partialText += tok.delta ?? "";
      handlers.onToken?.(tok);
    } else if (eventName === "done") {
      receivedTerminalEvent = true;
      handlers.onDone?.(parsed as unknown as RAGAnswerResponse);
    } else if (eventName === "error") {
      receivedTerminalEvent = true;
      handlers.onError?.(parsed as unknown as RAGStreamErrorPayload);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const block of parts) {
      if (block.trim()) processEventBlock(block);
    }
  }
  if (buffer.trim()) {
    processEventBlock(buffer);
  }
  if (!receivedTerminalEvent && !signal?.aborted) {
    handlers.onError?.({
      code: "stream_interrupted",
      detail:
        "The streaming connection closed before the response completed. Please retry.",
      partial_answer: partialText || undefined,
    });
  }
}

export function listRagHistory(limit = 30): Promise<{
  items: RAGAnswerResponse[];
  total: number;
}> {
  return apiRequest<{ items: RAGAnswerResponse[]; total: number }>(
    `/api/v1/rag/history?limit=${limit}`
  );
}

export function deleteRagHistoryItem(
  itemId: string
): Promise<{ deleted: boolean; question_id: string }> {
  return apiRequest<{ deleted: boolean; question_id: string }>(
    `/api/v1/rag/history/${encodeURIComponent(itemId)}`,
    { method: "DELETE" }
  );
}

export function deleteRagSession(
  sessionId: string
): Promise<{ deleted: boolean; session_id: string; deleted_count: number }> {
  return apiRequest<{ deleted: boolean; session_id: string; deleted_count: number }>(
    `/api/v1/rag/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" }
  );
}

export function clearRagHistory(): Promise<{ cleared: boolean; deleted_count: number }> {
  return apiRequest<{ cleared: boolean; deleted_count: number }>("/api/v1/rag/history", {
    method: "DELETE",
  });
}

// ── Settings & Model Registry ─────────────────────────────────────────────────
export function getSettings(): Promise<PublicSettingsPayload> {
  return apiRequest<PublicSettingsPayload>("/api/v1/settings");
}

export async function updateSettings(
  updates: Partial<
    Pick<
      PublicSettingsPayload,
      | "privacy_mode"
      | "allow_experimental_models"
      | "primary_llm_provider"
      | "fallback_llm_provider"
      | "groq_model"
      | "gemini_model"
      | "ollama_base_url"
      | "ollama_model"
      | "chunk_size_chars"
      | "chunk_overlap_chars"
      | "min_rag_similarity"
      | "connection_similarity_threshold"
    >
  >
): Promise<PublicSettingsPayload> {
  const res = await apiRequest<PublicSettingsPayload>("/api/v1/settings", {
    method: "PUT",
    body: JSON.stringify(updates),
  });
  notifyVaultUpdated();
  return res;
}

export async function updateSecrets(payload: {
  groq_api_key?: string | null;
  gemini_api_key?: string | null;
}): Promise<{
  updated_keys: string[];
  groq_api_key_configured: boolean;
  gemini_api_key_configured: boolean;
}> {
  const res = await apiRequest<{
    updated_keys: string[];
    groq_api_key_configured: boolean;
    gemini_api_key_configured: boolean;
  }>("/api/v1/settings/secrets", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  notifyVaultUpdated();
  return res;
}

export function getModels(params?: {
  include_experimental?: boolean;
  probe_live?: boolean;
}): Promise<ModelsRegistryResponse> {
  const sp = new URLSearchParams();
  if (params?.include_experimental) sp.set("include_experimental", "true");
  if (params?.probe_live) sp.set("probe_live", "true");
  const qs = sp.toString();
  return apiRequest<ModelsRegistryResponse>(`/api/v1/settings/models${qs ? `?${qs}` : ""}`);
}

export function testLlmConnection(): Promise<TestLLMResponse> {
  return apiRequest<TestLLMResponse>("/api/v1/settings/test-llm", {
    method: "POST",
  });
}

// ── Knowledge Discovery: Connections, Insights & 2D Graph ─────────────────────
export type ConnectionStratum = "high" | "medium" | "borderline";

export interface ConnectionNoteRef {
  id: string;
  title: string;
  relative_path: string;
  file_type: string;
  tags: string[];
  snippet: string;
}

export interface ConnectionItem {
  id: string;
  similarity: number;
  stratum: ConnectionStratum;
  has_wikilink: boolean;
  shared_tags: string[];
  explanation: string | null;
  explanation_provider: string | null;
  explanation_model: string | null;
  explanation_is_local: boolean;
  user_rating: number | null;
  rating_note: string | null;
  rated_at: string | null;
  note_a: ConnectionNoteRef;
  note_b: ConnectionNoteRef;
  updated_at: string;
  cached?: boolean;
}

export interface ConnectionsResponse {
  threshold: number;
  total: number;
  hidden_count: number;
  linked_count: number;
  by_stratum: Record<ConnectionStratum, number>;
  items: ConnectionItem[];
}

export interface ClusterPreview {
  cluster_index: number;
  label: string;
  key_themes: string[];
  cohesion_score: number;
  note_count: number;
  notes: Array<{
    id: string;
    title: string;
    relative_path: string;
    tags: string[];
  }>;
}

export interface InsightItem {
  id: string;
  cluster_label: string;
  summary_markdown: string;
  key_themes: string[];
  note_ids: string[];
  citations: CitationItem[];
  cohesion_score: number;
  provider_used: string;
  model_used: string;
  is_local_only: boolean;
  latency_ms: number;
  created_at: string;
}

export interface GraphNode {
  id: string;
  title: string;
  relative_path: string;
  file_type: string;
  word_count: number;
  chunk_count: number;
  tags: string[];
  primary_tag: string;
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  edge_type: "wikilink" | "semantic" | "both";
  has_wikilink: boolean;
  similarity: number | null;
  weight: number;
}

export interface GraphResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    node_count: number;
    edge_count: number;
    wikilink_edges: number;
    semantic_edges: number;
    hybrid_edges: number;
    isolated_nodes: number;
    semantic_threshold: number;
    top_tags: TagCount[];
  };
}

export function listConnections(params?: {
  threshold?: number;
  hidden_only?: boolean;
  tag?: string | null;
  stratum?: ConnectionStratum | null;
  limit?: number;
  recompute?: boolean;
}): Promise<ConnectionsResponse> {
  const sp = new URLSearchParams();
  if (params?.threshold !== undefined) sp.set("threshold", String(params.threshold));
  if (params?.hidden_only) sp.set("hidden_only", "true");
  if (params?.tag) sp.set("tag", params.tag);
  if (params?.stratum) sp.set("stratum", params.stratum);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.recompute !== undefined) sp.set("recompute", String(params.recompute));
  const qs = sp.toString();
  return apiRequest<ConnectionsResponse>(`/api/v1/connections${qs ? `?${qs}` : ""}`);
}

export function explainConnection(
  connectionId: string,
  forceRefresh = false
): Promise<ConnectionItem> {
  return apiRequest<ConnectionItem>(
    `/api/v1/connections/${encodeURIComponent(connectionId)}/explain`,
    {
      method: "POST",
      body: JSON.stringify({ force_refresh: forceRefresh }),
    }
  );
}

export function rateConnection(
  connectionId: string,
  rating: number,
  ratingNote?: string
): Promise<ConnectionItem> {
  return apiRequest<ConnectionItem>(
    `/api/v1/connections/${encodeURIComponent(connectionId)}/rating`,
    {
      method: "PUT",
      body: JSON.stringify({ rating, rating_note: ratingNote ?? null }),
    }
  );
}

export function listInsights(limit = 50): Promise<{ items: InsightItem[]; total: number }> {
  return apiRequest<{ items: InsightItem[]; total: number }>(`/api/v1/insights?limit=${limit}`);
}

export function previewInsightClusters(params?: {
  distance_threshold?: number;
  max_clusters?: number;
}): Promise<{
  distance_threshold: number;
  total: number;
  clusters: ClusterPreview[];
}> {
  const sp = new URLSearchParams();
  if (params?.distance_threshold !== undefined) {
    sp.set("distance_threshold", String(params.distance_threshold));
  }
  if (params?.max_clusters !== undefined) {
    sp.set("max_clusters", String(params.max_clusters));
  }
  const qs = sp.toString();
  return apiRequest(`/api/v1/insights/clusters${qs ? `?${qs}` : ""}`);
}

export function generateInsights(payload: {
  note_ids?: string[];
  cluster_label?: string;
  distance_threshold?: number;
  max_clusters?: number;
}): Promise<{ generated: InsightItem[]; count: number }> {
  return apiRequest<{ generated: InsightItem[]; count: number }>("/api/v1/insights/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteInsight(insightId: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/api/v1/insights/${encodeURIComponent(insightId)}`,
    { method: "DELETE" }
  );
}

export function getKnowledgeGraph(params?: {
  semantic_threshold?: number;
  include_semantic?: boolean;
  include_wikilinks?: boolean;
  tag?: string | null;
  max_semantic_edges_per_node?: number;
}): Promise<GraphResponse> {
  const sp = new URLSearchParams();
  if (params?.semantic_threshold !== undefined) {
    sp.set("semantic_threshold", String(params.semantic_threshold));
  }
  if (params?.include_semantic !== undefined) {
    sp.set("include_semantic", String(params.include_semantic));
  }
  if (params?.include_wikilinks !== undefined) {
    sp.set("include_wikilinks", String(params.include_wikilinks));
  }
  if (params?.tag) sp.set("tag", params.tag);
  if (params?.max_semantic_edges_per_node !== undefined) {
    sp.set("max_semantic_edges_per_node", String(params.max_semantic_edges_per_node));
  }
  const qs = sp.toString();
  return apiRequest<GraphResponse>(`/api/v1/graph${qs ? `?${qs}` : ""}`);
}

// ── Section 5 Evaluation Lab ──────────────────────────────────────────────────
export type EvalCategory =
  | "conceptual"
  | "factual"
  | "multi_note"
  | "paraphrase"
  | "out_of_vault";
export type TimingOrder = "manual_first" | "ai_first";
export type ClaimVerdict =
  | "pending"
  | "supported"
  | "unsupported"
  | "uncited"
  | "unverifiable";

export interface EvalQuestion {
  id: string;
  question: string;
  category: EvalCategory;
  expected_note_ids: string[];
  expected_notes: Array<{ id: string; title: string; relative_path: string }>;
  ground_truth_locked_at: string | null;
  is_locked: boolean;
  assigned_timing_order: TimingOrder;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RetrievalEngineMetrics {
  hit_at_5: number;
  hit_at_10: number;
  recall_at_5: number;
  recall_at_10: number;
  mrr: number;
  avg_latency_ms: number;
}

export interface RetrievalQuestionDetail {
  question_id: string;
  question: string;
  category: EvalCategory;
  expected_note_ids: string[];
  semantic: {
    hit_at_5: number;
    hit_at_10: number;
    recall_at_5: number;
    recall_at_10: number;
    mrr: number;
    first_relevant_rank: number | null;
    latency_ms: number;
    retrieved_note_ids: string[];
  };
  keyword: {
    hit_at_5: number;
    hit_at_10: number;
    recall_at_5: number;
    recall_at_10: number;
    mrr: number;
    first_relevant_rank: number | null;
    latency_ms: number;
    retrieved_note_ids: string[];
  };
}

export interface EvalRetrievalRun {
  id: string;
  run_type: string;
  top_k: number;
  question_count: number;
  metrics: {
    semantic: RetrievalEngineMetrics;
    keyword: RetrievalEngineMetrics;
    delta_semantic_minus_keyword: {
      hit_at_5: number;
      hit_at_10: number;
      recall_at_10: number;
      mrr: number;
    };
  };
  details: RetrievalQuestionDetail[];
  created_at: string;
}

export interface EvalClaim {
  id: string;
  text: string;
  cited_indices: number[];
  verdict: ClaimVerdict;
  note: string;
}

export interface EvalGroundednessReview {
  id: string;
  eval_question_id: string | null;
  question: string;
  answer: string;
  refused: boolean;
  expected_refusal: boolean;
  refusal_correct: boolean;
  provider_used: string;
  model_used: string;
  citations: CitationItem[];
  claims: EvalClaim[];
  claim_counts: Record<ClaimVerdict, number>;
  groundedness_rate: number | null;
  reviewer_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface EvalTimingTrial {
  id: string;
  eval_question_id: string;
  question?: string;
  order_used: TimingOrder;
  manual_seconds: number;
  ai_seconds: number;
  seconds_saved: number;
  manual_found: boolean;
  ai_found: boolean;
  notes: string | null;
  created_at: string;
}

export interface EvalSummaryPayload {
  benchmark: {
    total_questions: number;
    locked_questions: number;
    in_vault_questions: number;
    out_of_vault_questions: number;
    target_range: string;
  };
  latest_retrieval_run: EvalRetrievalRun | null;
  groundedness: {
    review_count: number;
    reviewed_claims: number;
    claim_counts: Record<ClaimVerdict, number>;
    supported_rate: number | null;
    unsupported_rate: number | null;
    uncited_rate: number | null;
    out_of_vault_tested: number;
    out_of_vault_refusal_rate: number | null;
  };
  connections: {
    total_pairs: number;
    rated_count: number;
    mean_rating: number | null;
    helpful_rate: number | null;
    by_stratum: Record<
      ConnectionStratum,
      {
        total_pairs: number;
        rated_count: number;
        mean_rating: number | null;
        helpful_rate: number | null;
      }
    >;
  };
  timing: {
    trial_count: number;
    manual_first_count: number;
    ai_first_count: number;
    mean_manual_seconds: number | null;
    median_manual_seconds: number | null;
    mean_ai_seconds: number | null;
    median_ai_seconds: number | null;
    mean_seconds_saved: number | null;
    percent_time_saved: number | null;
  };
  generated_at: string;
}

export function getEvalSummary(): Promise<EvalSummaryPayload> {
  return apiRequest<EvalSummaryPayload>("/api/v1/eval/summary");
}

export function listEvalQuestions(): Promise<{ items: EvalQuestion[]; total: number }> {
  return apiRequest<{ items: EvalQuestion[]; total: number }>("/api/v1/eval/questions");
}

export function createEvalQuestion(payload: {
  question: string;
  category: EvalCategory;
  expected_note_ids: string[];
  lock_immediately?: boolean;
  notes?: string;
}): Promise<EvalQuestion> {
  return apiRequest<EvalQuestion>("/api/v1/eval/questions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function lockEvalQuestion(questionId: string): Promise<EvalQuestion> {
  return apiRequest<EvalQuestion>(`/api/v1/eval/questions/${encodeURIComponent(questionId)}/lock`, {
    method: "POST",
  });
}

export function lockAllEvalQuestions(): Promise<{ locked_count: number; skipped_count: number }> {
  return apiRequest<{ locked_count: number; skipped_count: number }>(
    "/api/v1/eval/questions/lock-all",
    { method: "POST" }
  );
}

export function deleteEvalQuestion(questionId: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/api/v1/eval/questions/${encodeURIComponent(questionId)}`,
    { method: "DELETE" }
  );
}

export function runRetrievalBenchmark(payload?: {
  locked_only?: boolean;
  top_k?: number;
}): Promise<EvalRetrievalRun> {
  return apiRequest<EvalRetrievalRun>("/api/v1/eval/retrieval/run", {
    method: "POST",
    body: JSON.stringify(payload ?? { locked_only: true, top_k: 10 }),
  });
}

export function listGroundednessReviews(): Promise<{
  items: EvalGroundednessReview[];
  total: number;
}> {
  return apiRequest<{ items: EvalGroundednessReview[]; total: number }>("/api/v1/eval/groundedness");
}

export function runGroundednessSample(payload: {
  eval_question_id?: string;
  question?: string;
  expected_refusal?: boolean;
  top_k?: number;
}): Promise<EvalGroundednessReview> {
  return apiRequest<EvalGroundednessReview>("/api/v1/eval/groundedness/run", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateGroundednessReview(
  reviewId: string,
  payload: { claims: EvalClaim[]; reviewer_note?: string }
): Promise<EvalGroundednessReview> {
  return apiRequest<EvalGroundednessReview>(
    `/api/v1/eval/groundedness/${encodeURIComponent(reviewId)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

export function listTimingTrials(): Promise<{ items: EvalTimingTrial[]; total: number }> {
  return apiRequest<{ items: EvalTimingTrial[]; total: number }>("/api/v1/eval/timing");
}

export function recordTimingTrial(payload: {
  eval_question_id: string;
  manual_seconds: number;
  ai_seconds: number;
  order_used?: TimingOrder;
  manual_found?: boolean;
  ai_found?: boolean;
  notes?: string;
}): Promise<EvalTimingTrial> {
  return apiRequest<EvalTimingTrial>("/api/v1/eval/timing", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
