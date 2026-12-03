import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildLocalEnvReplacements,
  decodeEnvValue,
  isPlaceholderOrEmpty,
  mergeEnvContent,
  parseEnvAssignment,
  parseEnvLines,
  syncEnvLocalFile,
  validateEnvConsistency,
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

const LOCAL_REPLACEMENTS = buildLocalEnvReplacements({
  API_URL: "http://127.0.0.1:54321",
  PUBLISHABLE_KEY: "dummy-local-publishable-key",
  SECRET_KEY: "dummy-local-secret-key",
});

const tempDirs: string[] = [];

function createTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "setup-local-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("setup-local dotenv parsing helpers", () => {
  it("parses quoted, unquoted, spaced, and export-prefixed env lines while ignoring comments", () => {
    const parsed = parseEnvLines([
      "# status header",
      'API_URL="http://127.0.0.1:54321"',
      "PUBLISHABLE_KEY='dummy-local-publishable-key'",
      "  export   SECRET_KEY = dummy-local-secret-key # inline comment",
      'EMPTY_QUOTED=""',
      "EMPTY_SINGLE=''",
      'QUOTED_PLACEHOLDER="<your-local-supabase-publishable-key>"',
      'ADJACENT_COMMENT=<your-local-supabase-publishable-key>#replace-me',
      'QUOTED_HASH="value#kept"',
      'ESCAPED="hello \\"world\\""',
      "URL_WITH_SPACE =   https://sample-project.supabase.co  ",
    ].join("\n"));

    expect(parsed).toEqual({
      API_URL: "http://127.0.0.1:54321",
      PUBLISHABLE_KEY: "dummy-local-publishable-key",
      SECRET_KEY: "dummy-local-secret-key",
      EMPTY_QUOTED: "",
      EMPTY_SINGLE: "",
      QUOTED_PLACEHOLDER: "<your-local-supabase-publishable-key>",
      ADJACENT_COMMENT: "<your-local-supabase-publishable-key>",
      QUOTED_HASH: "value#kept",
      ESCAPED: 'hello "world"',
      URL_WITH_SPACE: "https://sample-project.supabase.co",
    });
  });

  it("extracts assignment metadata including export prefix", () => {
    expect(parseEnvAssignment("  # comment")).toBeNull();
    expect(parseEnvAssignment('export SUPABASE_SECRET_KEY = "dummy-value"')).toEqual({
      exportPrefix: "export ",
      key: "SUPABASE_SECRET_KEY",
      rawValue: ' "dummy-value"',
      value: "dummy-value",
    });
  });

  it("decodes values and identifies empty, quoted-empty, and quoted-placeholder values", () => {
    expect(decodeEnvValue('""')).toBe("");
    expect(decodeEnvValue("''")).toBe("");
    expect(decodeEnvValue('"<placeholder>" # comment')).toBe("<placeholder>");

    expect(isPlaceholderOrEmpty("")).toBe(true);
    expect(isPlaceholderOrEmpty("   ")).toBe(true);
    expect(isPlaceholderOrEmpty('""')).toBe(true);
    expect(isPlaceholderOrEmpty("''")).toBe(true);
    expect(isPlaceholderOrEmpty('"   "')).toBe(true);
    expect(isPlaceholderOrEmpty("<your-local-supabase-publishable-key>")).toBe(true);
    expect(isPlaceholderOrEmpty("<your-local-supabase-publishable-key>#replace-me")).toBe(true);
    expect(isPlaceholderOrEmpty('"<your-local-supabase-publishable-key>"')).toBe(true);
    expect(isPlaceholderOrEmpty("'<your-local-supabase-publishable-key>'")).toBe(true);
    expect(isPlaceholderOrEmpty(" # inline comment")).toBe(true);
    expect(isPlaceholderOrEmpty("#replace-me")).toBe(true);
    expect(isPlaceholderOrEmpty('"dummy-local-publishable-key"')).toBe(false);
    expect(isPlaceholderOrEmpty('"dummy#hash-kept"')).toBe(false);
    expect(isPlaceholderOrEmpty("dummy-local-publishable-key")).toBe(false);
  });

  it("builds local replacements including JWKS URL and secret key", () => {
    expect(LOCAL_REPLACEMENTS).toEqual({
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "dummy-local-publishable-key",
      SUPABASE_URL: "http://127.0.0.1:54321",
      SUPABASE_PUBLISHABLE_KEY: "dummy-local-publishable-key",
      SUPABASE_JWKS_URL: "http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
      SUPABASE_SECRET_KEY: "dummy-local-secret-key",
    });
  });
});

describe("mergeEnvContent and consistency checks", () => {
  it("fills unquoted, quoted-empty, and quoted-placeholder values in local .env.local without overwriting custom secrets", () => {
    const existingContent = [
      "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
      "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=""',
      "SUPABASE_URL=http://127.0.0.1:54321",
      'SUPABASE_PUBLISHABLE_KEY="<your-local-supabase-publishable-key>"',
      "SUPABASE_JWKS_URL=http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
      "export SUPABASE_SECRET_KEY = ''",
      "RESEND_API_KEY=dummy-custom-resend-key",
      "",
    ].join("\n");

    const result = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });

    expect(result.changed).toBe(true);
    expect(result.created).toBe(false);
    expect(result.consistent).toBe(true);
    expect(result.mode).toBe("local");
    expect(result.updatedKeys).toEqual([
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SECRET_KEY",
    ]);
    expect(result.content).toContain("RESEND_API_KEY=dummy-custom-resend-key");
    expect(result.content).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-local-publishable-key");
    expect(result.content).toContain("SUPABASE_PUBLISHABLE_KEY=dummy-local-publishable-key");
    expect(result.content).toContain("export SUPABASE_SECRET_KEY=dummy-local-secret-key");
  });

  it("recognizes spaced and export-prefixed assignments without appending overriding duplicates", () => {
    const existingContent = [
      "NEXT_PUBLIC_SITE_URL = http://localhost:3000",
      "export NEXT_PUBLIC_SUPABASE_URL = https://sample-project.supabase.co",
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "dummy-hosted-publishable-key"',
      "SUPABASE_URL = https://sample-project.supabase.co",
      "SUPABASE_PUBLISHABLE_KEY = dummy-hosted-publishable-key",
      "SUPABASE_JWKS_URL = https://sample-project.supabase.co/auth/v1/.well-known/jwks.json",
      "SUPABASE_SECRET_KEY = dummy-hosted-secret-key",
      "",
    ].join("\n");

    const result = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });

    expect(result.changed).toBe(false);
    expect(result.consistent).toBe(true);
    expect(result.mode).toBe("hosted");
    expect(result.updatedKeys).toEqual([]);
    expect(result.content).toBe(existingContent);
  });

  it("preserves hosted configuration even when SUPABASE_SECRET_KEY is blank instead of injecting the local secret", () => {
    const existingContent = [
      "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
      "NEXT_PUBLIC_SUPABASE_URL=https://sample-project.supabase.co",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-hosted-publishable-key",
      "SUPABASE_URL=https://sample-project.supabase.co",
      "SUPABASE_PUBLISHABLE_KEY=dummy-hosted-publishable-key",
      "SUPABASE_JWKS_URL=https://sample-project.supabase.co/auth/v1/.well-known/jwks.json",
      "SUPABASE_SECRET_KEY=",
      "RESEND_API_KEY=dummy-custom-resend-key",
      "",
    ].join("\n");

    const withoutForce = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });

    expect(withoutForce.changed).toBe(false);
    expect(withoutForce.consistent).toBe(true);
    expect(withoutForce.mode).toBe("hosted");
    expect(withoutForce.content).toBe(existingContent);
    expect(withoutForce.content).not.toContain("dummy-local-secret-key");

    const withForce = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: true,
    });

    expect(withForce.changed).toBe(true);
    expect(withForce.consistent).toBe(true);
    expect(withForce.mode).toBe("local");
    expect(withForce.content).toContain("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321");
    expect(withForce.content).toContain("SUPABASE_SECRET_KEY=dummy-local-secret-key");
    expect(withForce.content).toContain("RESEND_API_KEY=dummy-custom-resend-key");
  });

  it("treats URL and publishable key as a single unit and never mixes hosted and local credentials", () => {
    const hostedUrlBlankKey = [
      "NEXT_PUBLIC_SUPABASE_URL=https://sample-project.supabase.co",
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=""',
      "",
    ].join("\n");

    const res1 = mergeEnvContent({
      existingContent: hostedUrlBlankKey,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });
    expect(res1.changed).toBe(false);
    expect(res1.consistent).toBe(false);
    expect(res1.mode).toBe("inconsistent");
    expect(res1.content).toBe(hostedUrlBlankKey);
    expect(res1.content).not.toContain("dummy-local-publishable-key");

    const blankUrlHostedKey = [
      "NEXT_PUBLIC_SUPABASE_URL=",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-hosted-publishable-key",
      "",
    ].join("\n");

    const res2 = mergeEnvContent({
      existingContent: blankUrlHostedKey,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });
    expect(res2.changed).toBe(false);
    expect(res2.consistent).toBe(false);
    expect(res2.mode).toBe("inconsistent");
    expect(res2.content).toBe(blankUrlHostedKey);
    expect(res2.content).not.toContain("http://127.0.0.1:54321");

    const localUrlHostedKey = [
      "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-hosted-publishable-key",
      "",
    ].join("\n");

    const res3 = mergeEnvContent({
      existingContent: localUrlHostedKey,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });
    expect(res3.changed).toBe(false);
    expect(res3.consistent).toBe(false);
    expect(res3.mode).toBe("inconsistent");
  });

  it("detects mixed project settings in validateEnvConsistency", () => {
    const mixed = validateEnvConsistency(
      {
        NEXT_PUBLIC_SUPABASE_URL: "https://sample-project.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "dummy-local-publishable-key",
        SUPABASE_URL: "http://127.0.0.1:54321",
        SUPABASE_SECRET_KEY: "dummy-local-secret-key",
      },
      LOCAL_REPLACEMENTS,
    );

    expect(mixed.consistent).toBe(false);
    expect(mixed.mode).toBe("inconsistent");
    expect(mixed.issues.length).toBeGreaterThanOrEqual(3);
  });

  it("respects last duplicate assignment so earlier empty line does not clobber configured value", () => {
    const existingContent = [
      "NEXT_PUBLIC_SUPABASE_URL=https://sample-project.supabase.co",
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=""',
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy-hosted-publishable-key",
      "",
    ].join("\n");

    const result = mergeEnvContent({
      existingContent,
      templateContent: TEMPLATE,
      replacements: LOCAL_REPLACEMENTS,
      force: false,
    });

    expect(result.changed).toBe(false);
    expect(result.consistent).toBe(true);
    expect(result.mode).toBe("hosted");
    expect(result.content).toBe(existingContent);
  });
});

describe("syncEnvLocalFile race-safe and symlink-safe file I/O", () => {
  it("creates .env.local atomically from .env.example when absent", () => {
    const dir = createTempDir();
    const envExamplePath = join(dir, ".env.example");
    const envLocalPath = join(dir, ".env.local");
    writeFileSync(envExamplePath, TEMPLATE, "utf8");

    const result = syncEnvLocalFile({
      envLocalPath,
      envExamplePath,
      replacements: LOCAL_REPLACEMENTS,
    });

    expect(result.written).toBe(true);
    expect(result.created).toBe(true);
    expect(result.consistent).toBe(true);
    expect(existsSync(envLocalPath)).toBe(true);

    const written = parseEnvLines(readFileSync(envLocalPath, "utf8"));
    expect(written.NEXT_PUBLIC_SUPABASE_URL).toBe("http://127.0.0.1:54321");
    expect(written.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("dummy-local-publishable-key");
    expect(written.SUPABASE_SECRET_KEY).toBe("dummy-local-secret-key");
    expect(readdirSync(dir).filter((name) => name.includes(".tmp"))).toEqual([]);

    if (process.platform !== "win32") {
      expect(statSync(envLocalPath).mode & 0o777).toBe(0o600);
    }
  });

  it("updates existing .env.local atomically while preserving permissions and leaving no temp files", () => {
    const dir = createTempDir();
    const envExamplePath = join(dir, ".env.example");
    const envLocalPath = join(dir, ".env.local");
    writeFileSync(envExamplePath, TEMPLATE, "utf8");
    writeFileSync(
      envLocalPath,
      [
        "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=""',
        "RESEND_API_KEY=dummy-custom-resend-key",
        "",
      ].join("\n"),
      "utf8",
    );
    if (process.platform !== "win32") {
      chmodSync(envLocalPath, 0o640);
    }

    const result = syncEnvLocalFile({
      envLocalPath,
      envExamplePath,
      replacements: LOCAL_REPLACEMENTS,
    });

    expect(result.written).toBe(true);
    expect(result.created).toBe(false);
    expect(result.consistent).toBe(true);

    const written = parseEnvLines(readFileSync(envLocalPath, "utf8"));
    expect(written.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe("dummy-local-publishable-key");
    expect(written.RESEND_API_KEY).toBe("dummy-custom-resend-key");
    expect(readdirSync(dir).filter((name) => name.includes(".tmp"))).toEqual([]);

    if (process.platform !== "win32") {
      expect(statSync(envLocalPath).mode & 0o777).toBe(0o640);
    }
  });

  it("does not write or overwrite when .env.local has partial/inconsistent configuration", () => {
    const dir = createTempDir();
    const envLocalPath = join(dir, ".env.local");
    const partial = [
      "NEXT_PUBLIC_SUPABASE_URL=https://sample-project.supabase.co",
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=""',
      "",
    ].join("\n");
    writeFileSync(envLocalPath, partial, "utf8");

    const result = syncEnvLocalFile({
      envLocalPath,
      envExamplePath: join(dir, ".env.example"),
      replacements: LOCAL_REPLACEMENTS,
    });

    expect(result.written).toBe(false);
    expect(result.consistent).toBe(false);
    expect(readFileSync(envLocalPath, "utf8")).toBe(partial);
  });

  it("rejects non-regular files at .env.local", () => {
    const dir = createTempDir();
    const envLocalPath = join(dir, ".env.local");
    mkdirSync(envLocalPath);

    expect(() =>
      syncEnvLocalFile({
        envLocalPath,
        envExamplePath: join(dir, ".env.example"),
        replacements: LOCAL_REPLACEMENTS,
      }),
    ).toThrow(/regular file/i);
  });

  it("refuses to follow symlinks when OS supports O_NOFOLLOW and symlinks", () => {
    const dir = createTempDir();
    const targetPath = join(dir, "target.env");
    const envLocalPath = join(dir, ".env.local");
    writeFileSync(targetPath, "RESEND_API_KEY=dummy-custom-resend-key\n", "utf8");

    let symlinkCreated = false;
    try {
      symlinkSync(targetPath, envLocalPath);
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    if (symlinkCreated && process.platform !== "win32") {
      expect(() =>
        syncEnvLocalFile({
          envLocalPath,
          envExamplePath: join(dir, ".env.example"),
          replacements: LOCAL_REPLACEMENTS,
        }),
      ).toThrow(/symbolic link/i);
      expect(readFileSync(targetPath, "utf8")).toBe("RESEND_API_KEY=dummy-custom-resend-key\n");
    }
  });
});
