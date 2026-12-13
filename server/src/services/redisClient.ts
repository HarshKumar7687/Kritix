import { createClient } from "redis";
import { env } from "../config/env.js";

function buildRedisClient(url: string) {
  return createClient({
    url,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy(retries) {
        if (retries > 10) return false;
        return Math.min(retries * 250, 2_500);
      },
    },
  });
}

type RedisClient = ReturnType<typeof buildRedisClient>;

let client: RedisClient | null = null;
let ready = false;
let connectPromise: Promise<void> | null = null;

function safeErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Connects to Redis when REDIS_URL is configured; degrades gracefully if Redis is unavailable. */
export async function connectRedis(): Promise<void> {
  if (!env.REDIS_URL) return;
  if (connectPromise) return connectPromise;

  const instance = buildRedisClient(env.REDIS_URL);

  instance.on("ready", () => {
    ready = true;
  });
  instance.on("end", () => {
    ready = false;
  });
  instance.on("error", (error) => {
    ready = false;
    if (env.NODE_ENV !== "test") {
      console.warn(`Redis warning: ${safeErrorText(error)}`);
    }
  });

  client = instance;
  connectPromise = instance.connect().then(() => {
    ready = true;
    console.info("Connected to Redis cache.");
  }).catch((error) => {
    ready = false;
    console.warn(`Redis connection unavailable (${safeErrorText(error)}); continuing with in-memory fallback.`);
  });
  return connectPromise;
}

export async function disconnectRedis(): Promise<void> {
  ready = false;
  connectPromise = null;
  if (!client) return;
  const active = client;
  client = null;
  try {
    if (active.isOpen) await active.quit();
  } catch {
    try {
      active.destroy();
    } catch {
      // Ignore disconnect errors during shutdown.
    }
  }
}

export function getRedisClient(): RedisClient | null {
  return ready && client ? client : null;
}

export function isRedisReady(): boolean {
  return ready && Boolean(client);
}

export function getRedisHealth(): "disabled" | "connected" | "disconnected" {
  if (!env.REDIS_URL) return "disabled";
  return isRedisReady() ? "connected" : "disconnected";
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setCachedJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.set(key, JSON.stringify(value), { EX: Math.max(1, Math.floor(ttlSeconds)) });
  } catch {
    // Cache writes are best-effort.
  }
}

export async function deleteCachedKeys(...keys: string[]): Promise<void> {
  const redis = getRedisClient();
  const valid = keys.filter(Boolean);
  if (!redis || valid.length === 0) return;
  try {
    await redis.del(valid);
  } catch {
    // Cache invalidation is best-effort.
  }
}

export function runtimeAppCacheKey(appSlug: string): string {
  return `kritix:runtime:app:${appSlug.toLowerCase()}`;
}

export const SITEMAP_CACHE_KEY = "kritix:seo:sitemap:xml";

export async function invalidatePublishedAppCache(appSlug: string | undefined): Promise<void> {
  const keys = [SITEMAP_CACHE_KEY];
  if (appSlug) keys.push(runtimeAppCacheKey(appSlug));
  await deleteCachedKeys(...keys);
}
