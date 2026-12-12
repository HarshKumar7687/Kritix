import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from "undici";
import { env } from "../config/env.js";

interface OllamaBodyReader {
  read(): Promise<{ done: boolean; value?: Uint8Array<ArrayBufferLike> }>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}

export interface OllamaResponse {
  body: { getReader(): OllamaBodyReader } | null;
  json(): Promise<unknown>;
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export function createOllamaHttpClient(timeoutMs: number) {
  const dispatcher = new Agent({ headersTimeout: timeoutMs, bodyTimeout: timeoutMs });
  return {
    fetch(url: string, init: UndiciRequestInit = {}): Promise<OllamaResponse> {
      return undiciFetch(url, { ...init, dispatcher });
    },
    close(): Promise<void> {
      return dispatcher.close();
    },
  };
}

const ollamaHttpClient = createOllamaHttpClient(env.OLLAMA_TIMEOUT_MS + 1_000);

export const fetchOllama = ollamaHttpClient.fetch;

function findOllamaError(error: unknown, predicate: (error: { name?: unknown; code?: unknown }) => boolean): boolean {
  const pending: unknown[] = [error];
  const visited = new Set<unknown>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current !== "object" || current === null || visited.has(current)) continue;
    visited.add(current);
    const candidate = current as { name?: unknown; code?: unknown; cause?: unknown };
    if (predicate(candidate)) return true;
    if (candidate.cause !== undefined) pending.push(candidate.cause);
  }
  return false;
}

export function isOllamaRequestTimeout(error: unknown): boolean {
  return findOllamaError(error, (candidate) =>
    candidate.name === "AbortError" ||
    candidate.name === "TimeoutError" ||
    candidate.name === "HeadersTimeoutError" ||
    candidate.name === "BodyTimeoutError" ||
    typeof candidate.code === "string" && /^UND_ERR_(?:CONNECT|HEADERS|BODY)_TIMEOUT$/.test(candidate.code),
  );
}

export function formatOllamaGenerationTimeoutMessage(timeoutMs: number): string {
  const minutes = Math.max(1, Math.ceil(timeoutMs / 60_000));
  return `Ollama exceeded the configured ${minutes}-minute limit while designing the full-stack app. Retry once; if it times out again, reduce the blueprint's pages, entities, or detail. The API timeout can be configured with OLLAMA_TIMEOUT_MS (maximum 15 minutes); restart the API after changing it.`;
}

export function isOllamaConnectionReset(error: unknown): boolean {
  return findOllamaError(error, (candidate) => candidate.code === "ECONNRESET" || candidate.code === "UND_ERR_SOCKET");
}

export function closeOllamaDispatcher(): Promise<void> {
  return ollamaHttpClient.close();
}
