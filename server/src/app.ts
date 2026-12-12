import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { HttpError } from "./http/errors.js";
import { errorHandler, notFoundHandler } from "./http/errorHandler.js";
import { aiRateLimit, assetReadRateLimit, authRateLimit, runtimeRateLimit } from "./middleware/rateLimits.js";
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
    response.status(200).json({ data: { status: "ok", timestamp: new Date().toISOString() } });
  });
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
