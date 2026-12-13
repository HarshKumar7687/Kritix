import "dotenv/config";
import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4_000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/kritix_builder"),
  REDIS_URL: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || /^rediss?:\/\//i.test(value), "REDIS_URL must start with redis:// or rediss://.")
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  PUBLIC_SITE_URL: z.string().trim().min(1).default("http://localhost"),
  JWT_SECRET: z.string().min(32),
  INTEGRATION_ENCRYPTION_KEY: z.string().min(32).optional(),
  JWT_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/).default("1h"),
  CLIENT_ORIGINS: z.string().default("http://localhost:5173,http://localhost:4173"),
  RUNTIME_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).default(60_000),
  RUNTIME_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).default(900_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).default(60_000),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  OLLAMA_BASE_URL: z
    .string()
    .url()
    .refine((value) => ["http:", "https:"].includes(new URL(value).protocol), "OLLAMA_BASE_URL must use HTTP or HTTPS.")
    .default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().trim().min(1).max(120).default("gemma3:4b"),
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(900_000).default(600_000),
});

const parsed = environmentSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  throw new Error(`Invalid server environment: ${issues}`);
}

if (
  parsed.data.NODE_ENV === "production" &&
  parsed.data.JWT_SECRET === "development-only-secret-change-before-deploy-32chars"
) {
  throw new Error("JWT_SECRET must be replaced before starting the production server.");
}

export const env = {
  ...parsed.data,
  INTEGRATION_ENCRYPTION_KEY: parsed.data.INTEGRATION_ENCRYPTION_KEY ?? parsed.data.JWT_SECRET,
  CLIENT_ORIGINS: parsed.data.CLIENT_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
};
