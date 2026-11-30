import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  githubWebhookPayloadSchema,
  verifyGitHubWebhookSignature,
} from "./github-webhooks";

const repository = {
  id: 12345,
  name: "sample",
  full_name: "oss-club/sample",
  html_url: "https://github.com/oss-club/sample",
  description: "A sample project",
  language: "TypeScript",
  stargazers_count: 7,
  forks_count: 2,
  open_issues_count: 3,
  private: false,
  archived: false,
  pushed_at: "2026-11-29T12:30:00Z",
  updated_at: "2026-11-30T12:30:00Z",
  owner: { login: "oss-club" },
};

describe("GitHub webhook validation", () => {
  it("accepts a valid SHA-256 signature for the exact raw body", () => {
    const rawBody = JSON.stringify({ action: "created", repository });
    const signature = `sha256=${createHmac("sha256", "webhook-secret").update(rawBody).digest("hex")}`;

    expect(verifyGitHubWebhookSignature(rawBody, signature, "webhook-secret")).toBe(true);
    expect(verifyGitHubWebhookSignature(`${rawBody} `, signature, "webhook-secret")).toBe(false);
  });

  it("rejects missing, malformed, or invalid signatures", () => {
    expect(verifyGitHubWebhookSignature("{}", null, "webhook-secret")).toBe(false);
    expect(verifyGitHubWebhookSignature("{}", "sha256=xyz", "webhook-secret")).toBe(false);
    expect(verifyGitHubWebhookSignature("{}", "sha256=" + "0".repeat(64), "webhook-secret")).toBe(false);
    expect(verifyGitHubWebhookSignature("{}", `sha256=${"0".repeat(64)}xyz`, "webhook-secret")).toBe(false);
    expect(verifyGitHubWebhookSignature("{}", "sha256=" + "0".repeat(64), "")).toBe(false);
  });

  it("validates the repository metadata needed for synchronization", () => {
    expect(githubWebhookPayloadSchema.safeParse({ action: "created", repository }).success).toBe(true);
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "created",
        repository: { ...repository, html_url: "http://example.test/repo" },
      }).success,
    ).toBe(false);
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "created",
        repository: { ...repository, stargazers_count: -1 },
      }).success,
    ).toBe(false);
  });
});
