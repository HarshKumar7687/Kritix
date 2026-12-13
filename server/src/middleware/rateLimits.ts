import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { OptionalRedisRateLimitStore } from "../services/redisRateLimitStore.js";

export const runtimeRateLimit = rateLimit({
  windowMs: env.RUNTIME_RATE_LIMIT_WINDOW_MS,
  max: env.RUNTIME_RATE_LIMIT_MAX,
  store: new OptionalRedisRateLimitStore("runtime"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many runtime requests. Try again later." } },
});

export const entityRecordRateLimit = rateLimit({
  windowMs: 60 * 1_000,
  max: 300,
  store: new OptionalRedisRateLimitStore("entity-records"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many entity record requests. Try again shortly." } },
});

export const authRateLimit = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  store: new OptionalRedisRateLimitStore("auth"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many authentication attempts. Try again later." } },
});

export const endUserAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1_000,
  max: 20,
  store: new OptionalRedisRateLimitStore("end-user-auth"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many sign-in attempts. Try again later." } },
});

export const aiRateLimit = rateLimit({
  windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
  max: env.AI_RATE_LIMIT_MAX,
  store: new OptionalRedisRateLimitStore("ai"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many AI requests. Try again later." } },
});

export const assetUploadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1_000,
  max: 30,
  store: new OptionalRedisRateLimitStore("asset-upload"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many image uploads. Try again later." } },
});

export const fileUploadRateLimit = rateLimit({
  windowMs: 60 * 60 * 1_000,
  max: 60,
  store: new OptionalRedisRateLimitStore("file-upload"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many file uploads. Try again later." } },
});

export const integrationTestRateLimit = rateLimit({
  windowMs: 60 * 1_000,
  max: 30,
  store: new OptionalRedisRateLimitStore("integration-test"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many integration test requests. Try again shortly." } },
});

export const assetReadRateLimit = rateLimit({
  windowMs: 60 * 1_000,
  max: 600,
  store: new OptionalRedisRateLimitStore("asset-read"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many image requests. Try again shortly." } },
});
