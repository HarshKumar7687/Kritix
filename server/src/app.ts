import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { HttpError } from "./http/errors.js";
import { asyncHandler } from "./http/asyncHandler.js";
import { errorHandler, notFoundHandler } from "./http/errorHandler.js";
import { aiRateLimit, assetReadRateLimit, authRateLimit, runtimeRateLimit } from "./middleware/rateLimits.js";
import { AppModel } from "./models/App.js";
import { getCachedJson, getRedisHealth, setCachedJson, SITEMAP_CACHE_KEY } from "./services/redisClient.js";
import { buildRobotsTxt, buildSitemapXml } from "./services/seoSitemap.js";
import { appRouter } from "./routes/apps.js";
import { aiRouter } from "./routes/ai.js";
import { authRouter } from "./routes/auth.js";
import { runtimeRouter } from "./routes/runtime.js";
import { assetRouter } from "./routes/assets.js";
import { backendRouter } from "./routes/backend.js";
import { accessManagementRouter } from "./routes/accessManagement.js";
import { automationStudioRouter } from "./routes/automationStudio.js";
import { componentLibraryRouter } from "./routes/componentLibrary.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (env.TRUST_PROXY > 0) app.set("trust proxy", env.TRUST_PROXY);
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (origin === undefined || env.CLIENT_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new HttpError(403, "ORIGIN_NOT_ALLOWED", "This browser origin is not allowed by the API."));
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Authorization", "Content-Type"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "1mb", strict: true }));

  app.get("/api/health", (_request, response) => {
    const mongoReady = mongoose.connection.readyState === 1;
    const redisHealth = getRedisHealth();
    const ok = mongoReady || env.NODE_ENV !== "production";
    response.status(ok ? 200 : 503).json({
      data: {
        status: ok ? "ok" : "degraded",
        timestamp: new Date().toISOString(),
        services: {
          mongodb: mongoReady ? "connected" : "disconnected",
          redis: redisHealth,
        },
      },
    });
  });

  app.get("/robots.txt", (request, response) => {
    const forwardedHost = request.get("x-forwarded-host") || request.get("host");
    const forwardedProto = request.get("x-forwarded-proto") || request.protocol || "http";
    const siteUrl = forwardedHost ? `${forwardedProto}://${forwardedHost}` : env.PUBLIC_SITE_URL;
    response.type("text/plain").send(buildRobotsTxt(siteUrl));
  });

  app.get(
    "/sitemap.xml",
    asyncHandler(async (request, response) => {
      const forwardedHost = request.get("x-forwarded-host") || request.get("host");
      const forwardedProto = request.get("x-forwarded-proto") || request.protocol || "http";
      const siteUrl = forwardedHost ? `${forwardedProto}://${forwardedHost}` : env.PUBLIC_SITE_URL;
      const cacheKey = `${SITEMAP_CACHE_KEY}:${siteUrl}`;
      const cached = await getCachedJson<string>(cacheKey);
      if (cached) {
        response.type("application/xml").send(cached);
        return;
      }
      const publishedApps = await AppModel.find({ isPublished: true }).select("slug updatedAt").sort({ updatedAt: -1 }).limit(1_000).lean();
      const xml = buildSitemapXml(siteUrl, publishedApps);
      await setCachedJson(cacheKey, xml, 300);
      response.type("application/xml").send(xml);
    }),
  );
  app.use("/api/auth", authRateLimit, authRouter);
  app.use("/api/ai", aiRateLimit, aiRouter);
  app.use("/api/runtime", runtimeRateLimit, runtimeRouter);
  app.use("/api/assets", assetReadRateLimit, assetRouter);
  app.use("/api", backendRouter);
  app.use("/api", accessManagementRouter);
  app.use("/api", automationStudioRouter);
  app.use("/api", componentLibraryRouter);
  app.use("/api", appRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
