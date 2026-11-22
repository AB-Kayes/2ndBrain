export interface HealthPayload {
  status: string;
  app: string;
  environment: string;
  backend_port: number;
  privacy_mode: "cloud_allowed" | "local_only";
  version: string;
}

export interface SystemStatsPayload {
  total_notes: number;
  indexed_notes: number;
  pending_notes: number;
  failed_notes: number;
  conflict_notes: number;
  total_chunks: number;
  total_words: number;
  total_tags: number;
  total_wikilinks: number;
  vector_chunk_count: number;
  vector_centroid_count: number;
  embedding_model: string;
  embedding_dimensions: number;
  privacy_mode: "cloud_allowed" | "local_only";
  backend_port: number;
  obsidian_roots_configured: boolean;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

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

export function getBackendHealth(): Promise<HealthPayload> {
  return apiRequest<HealthPayload>("/health");
}

export function getSystemStats(): Promise<SystemStatsPayload> {
  return apiRequest<SystemStatsPayload>("/api/v1/stats");
}
