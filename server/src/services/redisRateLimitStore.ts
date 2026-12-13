import { MemoryStore, type ClientRateLimitInfo, type Options, type Store } from "express-rate-limit";
import { getRedisClient } from "./redisClient.js";

/**
 * express-rate-limit store backed by Redis when connected, automatically falling back
 * to per-process MemoryStore when Redis is unconfigured or temporarily offline.
 */
export class OptionalRedisRateLimitStore implements Store {
  private readonly fallback = new MemoryStore();
  private windowMs = 60_000;

  constructor(private readonly namespace: string) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
    this.fallback.init(options);
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const redis = getRedisClient();
    if (!redis) return this.fallback.increment(key);

    const namespacedKey = `kritix:rl:${this.namespace}:${key}`;
    try {
      const totalHits = await redis.incr(namespacedKey);
      let ttlMs = await redis.pTTL(namespacedKey);
      if (totalHits === 1 || ttlMs < 0) {
        await redis.pExpire(namespacedKey, this.windowMs);
        ttlMs = this.windowMs;
      }
      return {
        totalHits,
        resetTime: new Date(Date.now() + Math.max(1, ttlMs)),
      };
    } catch {
      return this.fallback.increment(key);
    }
  }

  async decrement(key: string): Promise<void> {
    const redis = getRedisClient();
    if (!redis) return this.fallback.decrement(key);
    try {
      await redis.decr(`kritix:rl:${this.namespace}:${key}`);
    } catch {
      await this.fallback.decrement(key);
    }
  }

  async resetKey(key: string): Promise<void> {
    const redis = getRedisClient();
    await this.fallback.resetKey(key);
    if (!redis) return;
    try {
      await redis.del(`kritix:rl:${this.namespace}:${key}`);
    } catch {
      // Ignore reset errors on fallback.
    }
  }

  shutdown(): Promise<void> | void {
    return this.fallback.shutdown();
  }
}
