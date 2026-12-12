import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  createOllamaHttpClient,
  formatOllamaGenerationTimeoutMessage,
  isOllamaConnectionReset,
  isOllamaRequestTimeout,
} from "./ollamaHttp.js";

test("recognizes Undici response-header timeout as an Ollama timeout", async () => {
  const server = createServer((_request, response) => {
    setTimeout(() => {
      response.writeHead(200);
      response.end("too late");
    }, 2_500);
  });
  const client = createOllamaHttpClient(1_000);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    await assert.rejects(
      client.fetch(`http://127.0.0.1:${address.port}`, {
        signal: AbortSignal.timeout(4_000),
      }),
      (error: unknown) => isOllamaRequestTimeout(error),
    );
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("recognizes Undici timeout causes wrapped by fetch", () => {
  assert.equal(
    isOllamaRequestTimeout(new TypeError("fetch failed", { cause: Object.assign(new Error("timed out"), { code: "UND_ERR_HEADERS_TIMEOUT" }) })),
    true,
  );
  assert.equal(isOllamaRequestTimeout(new TypeError("fetch failed", { cause: Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" }) })), false);
});

test("explains the configured generation deadline and recovery steps", () => {
  const message = formatOllamaGenerationTimeoutMessage(600_000);

  assert.match(message, /configured 10-minute limit/);
  assert.match(message, /Retry once/);
  assert.match(message, /reduce the blueprint's pages, entities, or detail/);
  assert.match(message, /OLLAMA_TIMEOUT_MS \(maximum 15 minutes\)/);
  assert.match(message, /restart the API/);
});

test("distinguishes a reset upstream connection from an unreachable Ollama host", () => {
  assert.equal(isOllamaConnectionReset(new TypeError("fetch failed", { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) })), true);
  assert.equal(isOllamaConnectionReset(new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) })), false);
});
