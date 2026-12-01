import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createGitHubAppClient } from "./github-app";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = {
  GITHUB_APP_ID: "123",
  GITHUB_APP_INSTALLATION_ID: "456",
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};

function tokenResponse(): Response {
  return new Response(JSON.stringify({
    token: "PLACEHOLDER_INSTALLATION_TOKEN",
    expires_at: "2027-01-01T00:00:00Z",
  }), { status: 201, headers: { "content-type": "application/json" } });
}

describe("GitHub App API client", () => {
  it("retries secondary rate limits identified by the response body", async () => {
    let apiAttempts = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input).includes("/access_tokens")) {
        return tokenResponse();
      }
      apiAttempts += 1;
      if (apiAttempts === 1) {
        return new Response("You have exceeded a secondary rate limit.", {
          status: 403,
          headers: { "retry-after": "0.001" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json", "x-ratelimit-remaining": "42" },
      });
    });

    const github = await createGitHubAppClient(env, fetcher);
    await expect(github.getJson("/repos/oss-club/project")).resolves.toEqual({ ok: true });
    expect(apiAttempts).toBe(2);
    expect(github.getRateLimit().remaining).toBe(42);
  });

  it("retries transient server errors and rejects non-relative API paths", async () => {
    let apiAttempts = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input).includes("/access_tokens")) {
        return tokenResponse();
      }
      apiAttempts += 1;
      return apiAttempts === 1
        ? new Response("temporarily unavailable", { status: 503 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const github = await createGitHubAppClient(env, fetcher);
    await expect(github.getJson("/repos/oss-club/project")).resolves.toEqual({ ok: true });
    await expect(github.getJson("//example.test/path")).rejects.toMatchObject({ code: "invalid_path" });
    expect(apiAttempts).toBe(2);
  });
});
