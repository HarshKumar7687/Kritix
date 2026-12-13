import type { Server } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { connectToDatabase, disconnectFromDatabase } from "./db/connect.js";
import { closeOllamaDispatcher } from "./services/ollamaHttp.js";
import { connectRedis, disconnectRedis } from "./services/redisClient.js";

async function start(): Promise<void> {
  await connectToDatabase();
  await connectRedis();
  const app = createApp();
  const server: Server = await new Promise((resolve, reject) => {
    const listeningServer = app.listen(env.PORT, "0.0.0.0", () => resolve(listeningServer));
    listeningServer.once("error", reject);
  });
  const serverRequestTimeoutMs = Math.max(300_000, env.OLLAMA_TIMEOUT_MS + 60_000);
  server.requestTimeout = serverRequestTimeoutMs;
  server.headersTimeout = Math.max(server.headersTimeout, serverRequestTimeoutMs);

  console.info(`Kritix API listening on port ${env.PORT} in ${env.NODE_ENV} mode.`);

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`Received ${signal}; closing the API server.`);
    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      await closeOllamaDispatcher();
      await disconnectRedis();
      await disconnectFromDatabase();
    } catch (error) {
      console.error("The API server did not close cleanly.", error);
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

start().catch((error: unknown) => {
  console.error("The Kritix API failed to start.", error);
  process.exitCode = 1;
});
