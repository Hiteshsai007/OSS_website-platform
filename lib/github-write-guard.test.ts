import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for issue #42 / PRD 9.5: the website must perform no GitHub *write*
// operations. The only non-GET call in the platform is the App
// installation-token exchange (POST /app/installations/{id}/access_tokens),
// which is an authentication exchange against the App API, not a repository,
// issue, or pull-request write. This test fails if a write method ever appears.

const LIB_DIR = join(process.cwd(), "lib");

function githubClientSources(): Array<{ file: string; source: string }> {
  const files = readdirSync(LIB_DIR).filter(
    (file) => file.startsWith("github") && file.endsWith(".ts") && !file.endsWith(".test.ts"),
  );
  return files.map((file) => ({ file, source: readFileSync(join(LIB_DIR, file), "utf8") }));
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

describe("GitHub write guard", () => {
  it("finds the GitHub client modules to guard", () => {
    const files = githubClientSources().map((entry) => entry.file);
    expect(files).toContain("github-app.ts");
    expect(files).toContain("github-webhooks.ts");
  });

  it("allows exactly one POST — the installation-token exchange", () => {
    const sources = githubClientSources();
    const posts = sources.flatMap(({ file, source }) => {
      const cleaned = stripComments(source);
      const matches = cleaned.match(/method:\s*"(POST|PUT|PATCH|DELETE)"/g) ?? [];
      return matches.map((match) => ({ file, match }));
    });

    expect(posts).toEqual([{ file: "github-app.ts", match: 'method: "POST"' }]);
  });

  it("keeps the POST confined to the App access_tokens endpoint", () => {
    const source = stripComments(
      readFileSync(join(LIB_DIR, "github-app.ts"), "utf8"),
    );
    const postIndex = source.indexOf('method: "POST"');
    const window = source.slice(Math.max(0, postIndex - 600), postIndex + 100);
    expect(window).toContain("access_tokens");
  });

  it("rejects write verbs spelled out in request helpers", () => {
    for (const { file, source } of githubClientSources()) {
      const cleaned = stripComments(source);
      // Template/variable-driven calls are not allowed to name write verbs.
      expect(cleaned, `${file} must not mention PUT/PATCH/DELETE`).not.toMatch(
        /\b(PUT|PATCH|DELETE)\b/,
      );
    }
  });
});
