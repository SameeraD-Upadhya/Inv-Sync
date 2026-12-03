import { describe, expect, it } from "vitest";
import { assertSafeTestDatabaseUrl, parseConfig } from "@/server/shared/config";

const validEnv = {
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://invsync:pass@localhost:5432/invsync",
  DIRECT_DATABASE_URL: "postgresql://invsync:pass@localhost:5432/invsync",
  WORKER_SECRET: "a".repeat(32),
  ADMIN_TOKEN: "b".repeat(32),
};

describe("parseConfig", () => {
  it("parses valid environment configuration with defaults", () => {
    const cfg = parseConfig(validEnv);
    expect(cfg.NODE_ENV).toBe("test");
    expect(cfg.RESERVATION_TTL_SECONDS).toBe(120);
    expect(cfg.DB_POOL_MAX).toBe(10);
    expect(cfg.LAB_ENABLED).toBe(true);
    expect(cfg.ALLOW_DESTRUCTIVE_DB).toBe(false);
  });

  it("throws readable error when required variables are missing", () => {
    expect(() => parseConfig({})).toThrow(/DATABASE_URL/);
  });

  it("throws when secrets are too short", () => {
    expect(() =>
      parseConfig({
        ...validEnv,
        WORKER_SECRET: "short",
      })
    ).toThrow(/WORKER_SECRET/);
  });
});

describe("assertSafeTestDatabaseUrl", () => {
  it("accepts local _test database URLs", () => {
    const url = "postgresql://invsync:pass@localhost:5432/invsync_test";
    expect(assertSafeTestDatabaseUrl(url)).toBe(url);
  });

  it("refuses non-local hosts", () => {
    expect(() =>
      assertSafeTestDatabaseUrl("postgresql://user:pass@ep-cool-host.neon.tech/invsync_test")
    ).toThrow(/non-local/);
  });

  it("refuses database names not ending in _test", () => {
    expect(() =>
      assertSafeTestDatabaseUrl("postgresql://invsync:pass@localhost:5432/invsync")
    ).toThrow(/_test/);
  });
});
