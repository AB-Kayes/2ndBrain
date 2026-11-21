export interface HealthPayload {
  status: string;
  app: string;
  environment: string;
  backend_port: number;
  privacy_mode: "cloud_allowed" | "local_only";
  version: string;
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
