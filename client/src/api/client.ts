export class ApiClientError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiClientError(0, "NETWORK_ERROR", "The API could not be reached. Check that the server is running.");
  }

  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = isObject(payload) && isObject(payload.error) ? payload.error : undefined;
    const code = error && typeof error.code === "string" ? error.code : "API_ERROR";
    const message = error && typeof error.message === "string" ? error.message : `The API returned HTTP ${response.status}.`;
    throw new ApiClientError(response.status, code, message);
  }
  if (!isObject(payload) || !Object.hasOwn(payload, "data")) {
    throw new ApiClientError(502, "INVALID_API_RESPONSE", "The API returned an invalid response.");
  }
  return payload.data as T;
}
