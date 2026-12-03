import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_DATABASE_URL: z.string().min(1, "DIRECT_DATABASE_URL is required"),
  TEST_DATABASE_URL: z.string().optional(),
  WORKER_SECRET: z.string().min(16, "WORKER_SECRET must be at least 16 characters"),
  ADMIN_TOKEN: z.string().min(16, "ADMIN_TOKEN must be at least 16 characters"),
  RESERVATION_TTL_SECONDS: z.coerce.number().int().positive().default(120),
  WORKER_LEASE_SECONDS: z.coerce.number().int().positive().default(60),
  WORKER_BATCH_SIZE: z.coerce.number().int().positive().default(100),
  WORKER_DRAIN_BUDGET_MS: z.coerce.number().int().positive().default(45000),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  LAB_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  ALLOW_DESTRUCTIVE_DB: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const missingOrInvalid = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${missingOrInvalid}`);
  }
  return result.data;
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = parseConfig(process.env);
  }
  return cachedConfig;
}

/**
 * Safety guard for test and destructive scripts: refuses non-local or non-_test URLs.
 */
export function assertSafeTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error("TEST_DATABASE_URL is required for test database operations");
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL");
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (!isLocal) {
    throw new Error(`Refusing non-local TEST_DATABASE_URL host: ${host}`);
  }
  const dbName = parsed.pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing TEST_DATABASE_URL whose database name does not end with _test: ${dbName}`);
  }
  return url;
}
