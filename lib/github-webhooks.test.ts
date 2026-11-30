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

const issue = {
  id: 123456,
  number: 7,
  title: "Add an accessible search field",
  html_url: "https://github.com/oss-club/sample/issues/7",
  state: "open",
  user: { login: "contributor" },
  labels: [{ name: "good first issue" }],
  created_at: "2026-11-28T12:00:00Z",
  updated_at: "2026-11-29T12:00:00Z",
  closed_at: null,
};

const pullRequest = {
  ...issue,
  id: 123457,
  number: 8,
  title: "Add accessible search",
  html_url: "https://github.com/oss-club/sample/pull/8",
  draft: false,
  merged: false,
  merged_at: null,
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

  it("validates issue, pull request, and review webhook payloads", () => {
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "opened",
        repository,
        issue,
      }).success,
    ).toBe(true);
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "opened",
        repository,
        pull_request: pullRequest,
      }).success,
    ).toBe(true);
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "submitted",
        repository,
        pull_request: pullRequest,
        review: {
          state: "changes_requested",
          submitted_at: "2026-11-30T12:30:00Z",
          user: { login: "reviewer" },
        },
      }).success,
    ).toBe(true);
    expect(
      githubWebhookPayloadSchema.safeParse({
        action: "submitted",
        repository,
        pull_request: pullRequest,
        review: {
          state: "commented",
          submitted_at: "not-a-date",
          user: { login: "reviewer" },
        },
      }).success,
    ).toBe(false);
  });
});
