import { describe, expect, it } from "vitest";
import {
  buildLocalEnvReplacements,
  isPlaceholderOrEmpty,
  mergeEnvContent,
  parseEnvLines,
} from "./setup-local.mjs";

const TEMPLATE = [
  "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
  "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-local-supabase-publishable-key>",
  "SUPABASE_URL=http://127.0.0.1:54321",
  "SUPABASE_PUBLISHABLE_KEY=<your-local-supabase-publishable-key>",
  "SUPABASE_JWKS_URL=http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
  "SUPABASE_SECRET_KEY=<your-local-supabase-secret-key>",
  "RESEND_API_KEY=",
  "",
].join("\n");

describe("setup-local helpers", () => {
  it("parses quoted and unquoted env status lines while ignoring comments", () => {
    const parsed = parseEnvLines([
      "# status header",
      'API_URL="http://127.0.0.1:54321"',
      "PUBLISHABLE_KEY='local-publishable-placeholder'",
      "SECRET_KEY=local-secret-placeholder",
    ].join("\n"));

    expect(parsed).toEqual({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "local-publishable-placeholder",
      SECRET_KEY: "local-secret-placeholder",
    });
  });

  it("identifies empty and placeholder values", () => {
    expect(isPlaceholderOrEmpty("")).toBe(true);
    expect(isPlaceholderOrEmpty("   ")).toBe(true);
    expect(isPlaceholderOrEmpty("<your-local-supabase-publishable-key>")).toBe(true);
    expect(isPlaceholderOrEmpty("local-publishable-placeholder")).toBe(false);
  });

  it("builds local replacements including JWKS URL and secret key", () => {
    const replacements = buildLocalEnvReplacements({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "local-publishable-placeholder",
      SECRET_KEY: "local-secret-placeholder",
    });

    expect(replacements).toEqual({
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-publishable-placeholder",
      SUPABASE_URL: "http://127.0.0.1:54321",
      SUPABASE_PUBLISHABLE_KEY: "local-publishable-placeholder",
      SUPABASE_JWKS_URL: "http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
      SUPABASE_SECRET_KEY: "local-secret-placeholder",
    });
  });

  it("fills placeholders in an existing .env.local without overwriting custom secrets", () => {
    const existingContent = [
      "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
      "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-local-supabase-publishable-key>",
      "SUPABASE_URL=http://127.0.0.1:54321",
      "SUPABASE_PUBLISHABLE_KEY=<your-local-supabase-publishable-key>",
      "SUPABASE_JWKS_URL=http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
      "SUPABASE_SECRET_KEY=<your-local-supabase-secret-key>",
      "RESEND_API_KEY=custom-resend-placeholder",
      "",
    ].join("\n");

    const replacements = buildLocalEnvReplacements({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "local-publishable-placeholder",
      SECRET_KEY: "local-secret-placeholder",
    });

    const result = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements,
      force: false,
    });

    expect(result.changed).toBe(true);
    expect(result.created).toBe(false);
    expect(result.updatedKeys).toEqual([
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SECRET_KEY",
    ]);
    expect(result.content).toContain("RESEND_API_KEY=custom-resend-placeholder");
    expect(result.content).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-publishable-placeholder");
    expect(result.content).toContain("SUPABASE_SECRET_KEY=local-secret-placeholder");
  });

  it("preserves already-configured Supabase values unless force is true", () => {
    const existingContent = [
      "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
      "NEXT_PUBLIC_SUPABASE_URL=https://custom-project.supabase.co",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=custom-publishable-placeholder",
      "SUPABASE_URL=https://custom-project.supabase.co",
      "SUPABASE_PUBLISHABLE_KEY=custom-publishable-placeholder",
      "SUPABASE_JWKS_URL=https://custom-project.supabase.co/auth/v1/.well-known/jwks.json",
      "SUPABASE_SECRET_KEY=custom-secret-placeholder",
      "RESEND_API_KEY=custom-resend-placeholder",
      "",
    ].join("\n");

    const replacements = buildLocalEnvReplacements({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "local-publishable-placeholder",
      SECRET_KEY: "local-secret-placeholder",
    });

    const withoutForce = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements,
      force: false,
    });
    expect(withoutForce.changed).toBe(false);
    expect(withoutForce.updatedKeys).toEqual([]);

    const withForce = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements,
      force: true,
    });
    expect(withForce.changed).toBe(true);
    expect(withForce.content).toContain("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321");
    expect(withForce.content).toContain("RESEND_API_KEY=custom-resend-placeholder");
  });
});
