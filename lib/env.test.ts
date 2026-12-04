import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicSupabaseConfig, getSupabaseUrl, normalizeEnvValue } from "./env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("normalizeEnvValue", () => {
  it("returns undefined for missing, blank, and angle-bracket placeholder values", () => {
    expect(normalizeEnvValue(undefined)).toBeUndefined();
    expect(normalizeEnvValue("")).toBeUndefined();
    expect(normalizeEnvValue("   ")).toBeUndefined();
    expect(normalizeEnvValue("<your-local-supabase-publishable-key>")).toBeUndefined();
  });

  it("trims and returns real configured values", () => {
    expect(normalizeEnvValue("  http://127.0.0.1:54321  ")).toBe("http://127.0.0.1:54321");
    expect(normalizeEnvValue("ci-placeholder-publishable-key")).toBe("ci-placeholder-publishable-key");
  });
});

describe("getSupabaseUrl", () => {
  it("returns undefined for missing, placeholder, non-http, or invalid URLs", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    expect(getSupabaseUrl()).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "<your-local-supabase-url>");
    expect(getSupabaseUrl()).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "not-a-url");
    expect(getSupabaseUrl()).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "ftp://supabase.example.com");
    expect(getSupabaseUrl()).toBeUndefined();
  });

  it("returns trimmed valid HTTP(S) URL independently of publishable key", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "  https://sample-project.supabase.co  ");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "<your-local-supabase-publishable-key>");
    expect(getSupabaseUrl()).toBe("https://sample-project.supabase.co");
  });
});

describe("getPublicSupabaseConfig", () => {
  it("returns null when URL or publishable key is missing, invalid, or a placeholder", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "<your-local-supabase-publishable-key>");
    expect(getPublicSupabaseConfig()).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "not-a-url");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local-publishable-placeholder");
    expect(getPublicSupabaseConfig()).toBeNull();
  });

  it("returns normalized config when both URL and publishable key are configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", " http://127.0.0.1:54321 ");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", " local-publishable-placeholder ");
    expect(getPublicSupabaseConfig()).toEqual({
      url: "http://127.0.0.1:54321",
      publishableKey: "local-publishable-placeholder",
    });
  });
});
