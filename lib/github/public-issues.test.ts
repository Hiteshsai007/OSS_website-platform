import { describe, expect, it, vi } from "vitest";
import {
  fetchPublicGitHubIssueDetail,
  fetchPublicGitHubIssueDetailWithStatus,
  fetchPublicGitHubPullRequests,
  fetchPublicGitHubRepoMetadata,
  fetchPublicGitHubRepoSnapshot,
  parseGitHubRepositoryUrl,
} from "./public-issues";

describe("public GitHub issue reader & URL parser", () => {
  it("parses valid GitHub repository URLs and rejects non-GitHub hosts", () => {
    expect(parseGitHubRepositoryUrl("https://github.com/Tarun4201/BullBridge")).toEqual({
      owner: "Tarun4201",
      name: "BullBridge",
      fullName: "Tarun4201/BullBridge",
      htmlUrl: "https://github.com/Tarun4201/BullBridge",
    });
    expect(parseGitHubRepositoryUrl("https://github.com/Hiteshsai007/agentforge.git")).toEqual({
      owner: "Hiteshsai007",
      name: "agentforge",
      fullName: "Hiteshsai007/agentforge",
      htmlUrl: "https://github.com/Hiteshsai007/agentforge",
    });
    expect(parseGitHubRepositoryUrl("https://gitlab.com/org/repo")).toBeNull();
  });

  it("filters out pull requests and maps issues, labels, and milestones", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/DemoRepo")) {
        return new Response(
          JSON.stringify({
            id: 42,
            name: "DemoRepo",
            full_name: "TestOrg/DemoRepo",
            html_url: "https://github.com/TestOrg/DemoRepo",
            description: "Demo",
            default_branch: "main",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/labels")) {
        return new Response(
          JSON.stringify([{ id: 1, name: "bug", color: "d73a4a", description: "Bug" }]),
          { status: 200 },
        );
      }
      if (url.includes("/milestones")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("page=1")) {
        return new Response(
          JSON.stringify([
            {
              id: 1001,
              number: 7,
              title: "Fix startup crash",
              body: "Details",
              html_url: "https://github.com/TestOrg/DemoRepo/issues/7",
              state: "open",
              status: { id: 3, name: "Todo", category: "planned" },
              comments: 3,
              user: { login: "alice" },
              labels: [{ id: 1, name: "bug", color: "d73a4a" }],
              created_at: "2026-12-01T10:00:00Z",
              updated_at: "2026-12-02T10:00:00Z",
            },
            {
              id: 1002,
              number: 8,
              title: "PR that looks like issue in REST endpoint",
              html_url: "https://github.com/TestOrg/DemoRepo/pull/8",
              state: "open",
              pull_request: { url: "https://api.github.com/repos/TestOrg/DemoRepo/pulls/8" },
              created_at: "2026-12-01T10:00:00Z",
              updated_at: "2026-12-02T10:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const snapshot = await fetchPublicGitHubRepoSnapshot("TestOrg/DemoRepo", fetcher);
    expect(snapshot.issues).toHaveLength(1);
    expect(snapshot.issues[0]).toMatchObject({
      number: 7,
      title: "Fix startup crash",
      status: { id: 3, name: "Todo", category: "planned" },
      comments: 3,
    });
    expect(snapshot.labels).toHaveLength(1);
  });

  it("loads issue details and comments from GitHub API", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/DemoRepo2")) {
        return new Response(
          JSON.stringify({
            id: 43,
            name: "DemoRepo2",
            full_name: "TestOrg/DemoRepo2",
            html_url: "https://github.com/TestOrg/DemoRepo2",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/issues/12/comments?per_page=100")) {
        return new Response(
          JSON.stringify([
            {
              id: 500,
              body: "Reproduced on main.",
              user: { login: "bob" },
              created_at: "2026-12-02T12:00:00Z",
              updated_at: "2026-12-02T12:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 99,
          number: 12,
          title: "Improve UI responsiveness",
          body: "Thread body",
          html_url: "https://github.com/TestOrg/DemoRepo2/issues/12",
          state: "open",
          comments: 1,
          user: { login: "carol" },
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-02T12:00:00Z",
        }),
        { status: 200 },
      );
    });

    const detail = await fetchPublicGitHubIssueDetail("TestOrg/DemoRepo2", 12, fetcher);
    expect(detail?.issue.title).toBe("Improve UI responsiveness");
    expect(detail?.comments).toHaveLength(1);
    expect(detail?.comments[0]?.body).toBe("Reproduced on main.");
  });

  it("refuses to expose issues or details for private repositories", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/SecretOrg/PrivateRepo")) {
        return new Response(
          JSON.stringify({
            id: 77,
            name: "PrivateRepo",
            full_name: "SecretOrg/PrivateRepo",
            html_url: "https://github.com/SecretOrg/PrivateRepo",
            private: true,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([{ id: 1, number: 1, title: "Secret" }]), { status: 200 });
    });

    const snapshot = await fetchPublicGitHubRepoSnapshot("SecretOrg/PrivateRepo", fetcher);
    expect(snapshot.ok).toBe(false);
    expect(snapshot.complete).toBe(false);
    expect(snapshot.repo).toBeNull();
    expect(snapshot.issues).toEqual([]);

    const detail = await fetchPublicGitHubIssueDetail("SecretOrg/PrivateRepo", 1, fetcher);
    expect(detail).toBeNull();
  });

  it("paginates public issues past 2 pages and reports incomplete snapshots on mid-fetch failure", async () => {
    const makePage = (start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: 2000 + start + idx,
        number: start + idx,
        title: `Issue #${start + idx}`,
        body: "body",
        html_url: `https://github.com/TestOrg/PaginatedRepo/issues/${start + idx}`,
        state: "open",
        comments: 0,
        user: { login: "alice" },
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-02T10:00:00Z",
      }));

    const completeFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/PaginatedRepo")) {
        return new Response(
          JSON.stringify({
            id: 90,
            name: "PaginatedRepo",
            full_name: "TestOrg/PaginatedRepo",
            html_url: "https://github.com/TestOrg/PaginatedRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/labels") || url.includes("/milestones")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("&page=1&")) return new Response(JSON.stringify(makePage(1, 100)), { status: 200 });
      if (url.includes("&page=2&")) return new Response(JSON.stringify(makePage(101, 100)), { status: 200 });
      if (url.includes("&page=3&")) return new Response(JSON.stringify(makePage(201, 15)), { status: 200 });
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const fullSnapshot = await fetchPublicGitHubRepoSnapshot("TestOrg/PaginatedRepo", completeFetcher);
    expect(fullSnapshot.ok).toBe(true);
    expect(fullSnapshot.complete).toBe(true);
    expect(fullSnapshot.issues).toHaveLength(215);

    const failingFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/FailingRepo")) {
        return new Response(
          JSON.stringify({
            id: 91,
            name: "FailingRepo",
            full_name: "TestOrg/FailingRepo",
            html_url: "https://github.com/TestOrg/FailingRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/labels") || url.includes("/milestones")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes("&page=1&")) return new Response(JSON.stringify(makePage(1, 100)), { status: 200 });
      return new Response(JSON.stringify({ message: "server error" }), { status: 500 });
    });

    const failedSnapshot = await fetchPublicGitHubRepoSnapshot("TestOrg/FailingRepo", failingFetcher);
    expect(failedSnapshot.ok).toBe(false);
    expect(failedSnapshot.complete).toBe(false);
    expect(failedSnapshot.repo?.private).toBe(false);
    expect(failedSnapshot.issues).toHaveLength(100);
    expect(failedSnapshot.failureReason).toBe("unavailable");
  });

  it("paginates public issue comments past 100 entries", async () => {
    const makeComments = (start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: 7000 + start + idx,
        body: `Comment ${start + idx}`,
        user: { login: "bob" },
        created_at: "2026-12-02T12:00:00Z",
        updated_at: "2026-12-02T12:00:00Z",
      }));

    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/LongThreadRepo")) {
        return new Response(
          JSON.stringify({
            id: 92,
            name: "LongThreadRepo",
            full_name: "TestOrg/LongThreadRepo",
            html_url: "https://github.com/TestOrg/LongThreadRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/issues/5/comments?per_page=100")) {
        return new Response(JSON.stringify(makeComments(1, 100)), { status: 200 });
      }
      if (url.endsWith("/issues/5/comments?per_page=100&page=2")) {
        return new Response(JSON.stringify(makeComments(101, 25)), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 555,
          number: 5,
          title: "Long discussion",
          body: "Body",
          html_url: "https://github.com/TestOrg/LongThreadRepo/issues/5",
          state: "open",
          comments: 125,
          user: { login: "carol" },
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-02T12:00:00Z",
        }),
        { status: 200 },
      );
    });

    const detail = await fetchPublicGitHubIssueDetail("TestOrg/LongThreadRepo", 5, fetcher);
    expect(detail?.comments).toHaveLength(125);
    expect(detail?.commentsComplete).toBe(true);
  });

  it("marks commentsComplete=false and skips caching when comment pagination hits a rate limit", async () => {
    const makeComments = (start: number, count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: 8000 + start + idx,
        body: `Comment ${start + idx}`,
        user: { login: "bob" },
        created_at: "2026-12-02T12:00:00Z",
        updated_at: "2026-12-02T12:00:00Z",
      }));

    let page2Calls = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/RateLimitedThread")) {
        return new Response(
          JSON.stringify({
            id: 93,
            name: "RateLimitedThread",
            full_name: "TestOrg/RateLimitedThread",
            html_url: "https://github.com/TestOrg/RateLimitedThread",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/issues/9/comments?per_page=100")) {
        return new Response(JSON.stringify(makeComments(1, 100)), { status: 200 });
      }
      if (url.endsWith("/issues/9/comments?per_page=100&page=2")) {
        page2Calls += 1;
        if (page2Calls === 1) {
          return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 403 });
        }
        return new Response(JSON.stringify(makeComments(101, 10)), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 556,
          number: 9,
          title: "Busy thread",
          body: "Body",
          html_url: "https://github.com/TestOrg/RateLimitedThread/issues/9",
          state: "open",
          comments: 110,
          user: { login: "carol" },
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-02T12:00:00Z",
        }),
        { status: 200 },
      );
    });

    const partial = await fetchPublicGitHubIssueDetail("TestOrg/RateLimitedThread", 9, fetcher);
    expect(partial?.comments).toHaveLength(100);
    expect(partial?.commentsComplete).toBe(false);

    // Because partial result was not cached, a subsequent call recovers all 110 comments
    const recovered = await fetchPublicGitHubIssueDetail("TestOrg/RateLimitedThread", 9, fetcher);
    expect(recovered?.comments).toHaveLength(110);
    expect(recovered?.commentsComplete).toBe(true);
  });

  it("fetches open, merged, and closed pull requests from GitHub's dedicated /pulls endpoint and deduplicates by number", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/PrRepo")) {
        return new Response(
          JSON.stringify({
            id: 99,
            name: "PrRepo",
            full_name: "TestOrg/PrRepo",
            html_url: "https://github.com/TestOrg/PrRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/pulls?state=open") && url.includes("page=1")) {
        return new Response(
          JSON.stringify([
            {
              id: 2001,
              number: 14,
              title: "Add project PR list",
              html_url: "https://github.com/TestOrg/PrRepo/pull/14",
              state: "open",
              draft: false,
              merged_at: null,
              user: { login: "ananya" },
              labels: [{ id: 1, name: "feature", color: "0e8a16" }],
              created_at: "2026-12-01T10:00:00Z",
              updated_at: "2026-12-03T10:00:00Z",
            },
            {
              id: 2004,
              number: 14,
              title: "Duplicate PR number",
              html_url: "https://github.com/TestOrg/PrRepo/pull/14",
              state: "open",
              created_at: "2026-12-01T10:00:00Z",
              updated_at: "2026-12-03T10:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes("/pulls?state=closed") && url.includes("page=1")) {
        return new Response(
          JSON.stringify([
            {
              id: 2002,
              number: 13,
              title: "Fix mobile nav spacing",
              html_url: "https://github.com/TestOrg/PrRepo/pull/13",
              state: "closed",
              draft: false,
              merged_at: "2026-12-02T15:00:00Z",
              user: { login: "rohan" },
              labels: [],
              created_at: "2026-11-30T10:00:00Z",
              updated_at: "2026-12-02T15:00:00Z",
            },
            {
              id: 2003,
              number: 12,
              title: "WIP experimental theme",
              html_url: "https://github.com/TestOrg/PrRepo/pull/12",
              state: "closed",
              draft: false,
              merged_at: null,
              user: { login: "dev" },
              labels: [],
              created_at: "2026-11-28T10:00:00Z",
              updated_at: "2026-11-29T10:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const snapshot = await fetchPublicGitHubPullRequests("TestOrg/PrRepo", fetcher);
    expect(snapshot.ok).toBe(true);
    expect(snapshot.complete).toBe(true);
    expect(snapshot.rateLimited).toBe(false);
    expect(snapshot.pullRequests).toHaveLength(3);
    expect(snapshot.pullRequests.map((pr) => ({ number: pr.number, state: pr.state, merged: Boolean(pr.merged_at) }))).toEqual([
      { number: 14, state: "open", merged: false },
      { number: 13, state: "closed", merged: true },
      { number: 12, state: "closed", merged: false },
    ]);
  });

  it("fails closed for private repositories and flags rate-limited pull request fetches", async () => {
    const privateFetcher = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          id: 100,
          name: "PrivatePrRepo",
          full_name: "SecretOrg/PrivatePrRepo",
          html_url: "https://github.com/SecretOrg/PrivatePrRepo",
          private: true,
        }),
        { status: 200 },
      ),
    );

    const privateSnapshot = await fetchPublicGitHubPullRequests("SecretOrg/PrivatePrRepo", privateFetcher);
    expect(privateSnapshot.ok).toBe(false);
    expect(privateSnapshot.pullRequests).toEqual([]);

    const rateLimitedFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/RateLimitedPrRepo")) {
        return new Response(
          JSON.stringify({
            id: 101,
            name: "RateLimitedPrRepo",
            full_name: "TestOrg/RateLimitedPrRepo",
            html_url: "https://github.com/TestOrg/RateLimitedPrRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 403 });
    });

    const limitedSnapshot = await fetchPublicGitHubPullRequests("TestOrg/RateLimitedPrRepo", rateLimitedFetcher);
    expect(limitedSnapshot.ok).toBe(false);
    expect(limitedSnapshot.rateLimited).toBe(true);
    expect(limitedSnapshot.pullRequests).toEqual([]);
  });

  it("classifies public issue details, 0-comment optimization, 404s, PR mismatches, private repos, rate limits, and network/server errors", async () => {
    const publicZeroCommentFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/Tarun4201/BullBridge")) {
        return new Response(
          JSON.stringify({
            id: 1201978195,
            name: "BullBridge",
            full_name: "Tarun4201/BullBridge",
            html_url: "https://github.com/Tarun4201/BullBridge",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/repos/Tarun4201/BullBridge/issues/56")) {
        return new Response(
          JSON.stringify({
            id: 6712284059,
            number: 56,
            title: "[Enhancement] Add Android tactile Haptic Feedback",
            body: "Add expo-haptics support.",
            html_url: "https://github.com/Tarun4201/BullBridge/issues/56",
            state: "open",
            comments: 0,
            user: { login: "Tarun4201" },
            labels: [{ id: 1, name: "type:enhancement", color: "a2eeef" }],
            created_at: "2026-12-01T04:12:17Z",
            updated_at: "2026-12-01T04:12:17Z",
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ message: "unexpected comments fetch" }), { status: 500 });
    });

    const okRes = await fetchPublicGitHubIssueDetailWithStatus(
      "Tarun4201/BullBridge",
      56,
      publicZeroCommentFetcher,
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.detail.issue.number).toBe(56);
      expect(okRes.detail.commentsComplete).toBe(true);
      expect(okRes.detail.comments).toEqual([]);
    }
    expect(publicZeroCommentFetcher).toHaveBeenCalledTimes(2);

    const missingIssueFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/MissingIssueRepo")) {
        return new Response(
          JSON.stringify({
            id: 201,
            name: "MissingIssueRepo",
            full_name: "TestOrg/MissingIssueRepo",
            html_url: "https://github.com/TestOrg/MissingIssueRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    });
    expect(
      await fetchPublicGitHubIssueDetailWithStatus("TestOrg/MissingIssueRepo", 9999, missingIssueFetcher),
    ).toMatchObject({ ok: false, reason: "not_found", scope: "issue", status: 404 });

    const prMismatchFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/PrMismatchRepo")) {
        return new Response(
          JSON.stringify({
            id: 202,
            name: "PrMismatchRepo",
            full_name: "TestOrg/PrMismatchRepo",
            html_url: "https://github.com/TestOrg/PrMismatchRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 300,
          number: 12,
          title: "Pull request",
          html_url: "https://github.com/TestOrg/PrMismatchRepo/pull/12",
          state: "open",
          pull_request: { url: "https://api.github.com/repos/TestOrg/PrMismatchRepo/pulls/12" },
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        }),
        { status: 200 },
      );
    });
    expect(
      await fetchPublicGitHubIssueDetailWithStatus("TestOrg/PrMismatchRepo", 12, prMismatchFetcher),
    ).toMatchObject({ ok: false, reason: "not_found", scope: "pull_request", status: 404 });

    const forbiddenFetcher = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 }),
    );
    expect(
      await fetchPublicGitHubRepoMetadata("SecretOrg/ForbiddenRepo", forbiddenFetcher),
    ).toMatchObject({ ok: false, reason: "private_or_inaccessible", status: 403 });

    const rateLimitedFetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "retry-after": "120",
          },
        }),
    );
    expect(
      await fetchPublicGitHubIssueDetailWithStatus("TestOrg/RateLimitedRepo", 5, rateLimitedFetcher),
    ).toMatchObject({ ok: false, reason: "rate_limited", retryAfterSeconds: 120, status: 403 });

    const networkFailureFetcher = vi.fn<typeof fetch>(async () => {
      throw new Error("ECONNRESET");
    });
    expect(
      await fetchPublicGitHubIssueDetailWithStatus("TestOrg/NetworkDownRepo", 5, networkFailureFetcher),
    ).toMatchObject({ ok: false, reason: "unavailable", status: 0 });

    const serverErrorFetcher = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ message: "Bad Gateway" }), { status: 502 }),
    );
    expect(
      await fetchPublicGitHubIssueDetailWithStatus("TestOrg/ServerErrorRepo", 5, serverErrorFetcher),
    ).toMatchObject({ ok: false, reason: "unavailable", status: 502 });

    expect(
      await fetchPublicGitHubRepoSnapshot("SecretOrg/SnapshotPrivateRepo", forbiddenFetcher),
    ).toMatchObject({
      ok: false,
      repo: null,
      rateLimited: false,
      failureReason: "private_or_inaccessible",
    });
    expect(
      await fetchPublicGitHubRepoSnapshot("TestOrg/SnapshotRateLimitedRepo", rateLimitedFetcher),
    ).toMatchObject({
      ok: false,
      repo: null,
      rateLimited: true,
      failureReason: "rate_limited",
      retryAfterSeconds: 120,
    });
    expect(
      await fetchPublicGitHubRepoSnapshot("TestOrg/SnapshotServerErrorRepo", serverErrorFetcher),
    ).toMatchObject({
      ok: false,
      repo: null,
      rateLimited: false,
      failureReason: "unavailable",
    });
  });

  it("validates and safely encodes owner/repo path segments without breaking valid GitHub repos", async () => {
    expect(parseGitHubRepositoryUrl("https://github.com/org/..")).toBeNull();
    expect(parseGitHubRepositoryUrl("https://github.com/org/.")).toBeNull();
    expect(parseGitHubRepositoryUrl("https://github.com/org%2Fevil/repo")).toBeNull();
    expect(parseGitHubRepositoryUrl("https://github.com/vercel/next.js")).toEqual({
      owner: "vercel",
      name: "next.js",
      fullName: "vercel/next.js",
      htmlUrl: "https://github.com/vercel/next.js",
    });

    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/vercel/next.js")) {
        return new Response(
          JSON.stringify({
            id: 70107786,
            name: "next.js",
            full_name: "vercel/next.js",
            html_url: "https://github.com/vercel/next.js",
            private: false,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    });

    for (const unsafe of [
      "../etc/passwd",
      "owner/..",
      "owner/.",
      "owner/repo?per_page=1",
      "owner/repo#fragment",
      "owner/repo/extra",
      "owner%2Fevil/repo",
      "owner with space/repo",
    ]) {
      expect(await fetchPublicGitHubRepoMetadata(unsafe, fetcher)).toMatchObject({
        ok: false,
        reason: "not_found",
        status: 404,
      });
      expect(await fetchPublicGitHubIssueDetailWithStatus(unsafe, 1, fetcher)).toMatchObject({
        ok: false,
        reason: "not_found",
        scope: "repository",
        status: 404,
      });
      expect(await fetchPublicGitHubRepoSnapshot(unsafe, fetcher)).toMatchObject({
        ok: false,
        repo: null,
        failureReason: "not_found",
      });
      expect(await fetchPublicGitHubPullRequests(unsafe, fetcher)).toMatchObject({
        ok: false,
        pullRequests: [],
      });
    }
    expect(fetcher).not.toHaveBeenCalled();

    const validMeta = await fetchPublicGitHubRepoMetadata("vercel/next.js", fetcher);
    expect(validMeta).toMatchObject({ ok: true, repo: { full_name: "vercel/next.js" } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.github.com/repos/vercel/next.js");
  });

  it("uses cache: no-store on fetches and prevents custom fetchers from reading or polluting shared caches", async () => {
    const globalCalls: Array<{ url: string; init?: RequestInit }> = [];
    const globalFetchMock = vi.fn<typeof fetch>(async (input, init) => {
      globalCalls.push({ url: String(input), init });
      const url = String(input);
      if (url.endsWith("/repos/TestOrg/CacheIsolationRepo")) {
        return new Response(
          JSON.stringify({
            id: 5001,
            name: "CacheIsolationRepo",
            full_name: "TestOrg/CacheIsolationRepo",
            html_url: "https://github.com/TestOrg/CacheIsolationRepo",
            private: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/repos/TestOrg/CacheIsolationRepo/issues/7")) {
        return new Response(
          JSON.stringify({
            id: 5002,
            number: 7,
            title: "Global fetch title",
            body: "Global body",
            html_url: "https://github.com/TestOrg/CacheIsolationRepo/issues/7",
            state: "open",
            comments: 0,
            user: { login: "alice" },
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/pulls")) {
        return new Response(
          JSON.stringify([
            {
              id: 5003,
              number: 11,
              title: "Global PR",
              html_url: "https://github.com/TestOrg/CacheIsolationRepo/pull/11",
              state: "open",
              user: { login: "alice" },
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    vi.stubGlobal("fetch", globalFetchMock);
    try {
      const firstDefault = await fetchPublicGitHubIssueDetailWithStatus(
        "TestOrg/CacheIsolationRepo",
        7,
      );
      expect(firstDefault).toMatchObject({
        ok: true,
        detail: { issue: { title: "Global fetch title" } },
      });
      expect(globalCalls.every((c) => c.init?.cache === "no-store")).toBe(true);
      expect(globalCalls.some((c) => c.init && "next" in c.init)).toBe(false);

      // Default fetch hits shared in-memory detailCache on repeat call.
      const callCountAfterFirst = globalFetchMock.mock.calls.length;
      const secondDefault = await fetchPublicGitHubIssueDetailWithStatus(
        "TestOrg/CacheIsolationRepo",
        7,
      );
      expect(secondDefault).toMatchObject({
        ok: true,
        detail: { issue: { title: "Global fetch title" } },
      });
      expect(globalFetchMock).toHaveBeenCalledTimes(callCountAfterFirst);

      // Also warm listCache and pullRequestCache via default fetch.
      await fetchPublicGitHubRepoSnapshot("TestOrg/CacheIsolationRepo");
      await fetchPublicGitHubPullRequests("TestOrg/CacheIsolationRepo");

      // Custom fetcher A must bypass all shared caches populated by default fetch.
      const customFetcherA = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith("/repos/TestOrg/CacheIsolationRepo")) {
          return new Response(
            JSON.stringify({
              id: 5001,
              name: "CacheIsolationRepo",
              full_name: "TestOrg/CacheIsolationRepo",
              html_url: "https://github.com/TestOrg/CacheIsolationRepo",
              private: false,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/repos/TestOrg/CacheIsolationRepo/issues/7")) {
          return new Response(
            JSON.stringify({
              id: 5002,
              number: 7,
              title: "Custom A title",
              body: "Custom A body",
              html_url: "https://github.com/TestOrg/CacheIsolationRepo/issues/7",
              state: "open",
              comments: 0,
              user: { login: "bob" },
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            }),
            { status: 200 },
          );
        }
        if (url.includes("/pulls?state=open")) {
          return new Response(
            JSON.stringify([
              {
                id: 6003,
                number: 22,
                title: "Custom A PR",
                html_url: "https://github.com/TestOrg/CacheIsolationRepo/pull/22",
                state: "open",
                user: { login: "bob" },
                created_at: "2026-12-02T00:00:00Z",
                updated_at: "2026-12-02T00:00:00Z",
              },
            ]),
            { status: 200 },
          );
        }
        if (url.includes("/issues?state=all")) {
          return new Response(
            JSON.stringify([
              {
                id: 6004,
                number: 777,
                title: "Custom A snapshot issue",
                body: "Unique snapshot body",
                html_url: "https://github.com/TestOrg/CacheIsolationRepo/issues/777",
                state: "open",
                comments: 0,
                user: { login: "bob" },
                created_at: "2026-12-02T00:00:00Z",
                updated_at: "2026-12-02T00:00:00Z",
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      });

      const customIssueA = await fetchPublicGitHubIssueDetailWithStatus(
        "TestOrg/CacheIsolationRepo",
        7,
        customFetcherA,
      );
      expect(customIssueA).toMatchObject({
        ok: true,
        detail: { issue: { title: "Custom A title" } },
      });
      expect(customFetcherA).toHaveBeenCalledTimes(2);

      const customPrsA = await fetchPublicGitHubPullRequests(
        "TestOrg/CacheIsolationRepo",
        customFetcherA,
      );
      expect(customPrsA.pullRequests.map((pr) => pr.title)).toEqual(["Custom A PR"]);

      const customSnapshotA = await fetchPublicGitHubRepoSnapshot(
        "TestOrg/CacheIsolationRepo",
        customFetcherA,
      );
      expect(customSnapshotA.ok).toBe(true);
      expect(customSnapshotA.issues.map((issue) => issue.title)).toEqual(["Custom A snapshot issue"]);

      // Custom fetcher B on an isolated repo must not hit customFetcherA's responses or shared cache.
      const customFetcherB = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith("/repos/TestOrg/CacheIsolationB")) {
          return new Response(
            JSON.stringify({
              id: 7001,
              name: "CacheIsolationB",
              full_name: "TestOrg/CacheIsolationB",
              html_url: "https://github.com/TestOrg/CacheIsolationB",
              private: false,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            id: 7002,
            number: 1,
            title: "First fetcher B title",
            html_url: "https://github.com/TestOrg/CacheIsolationB/issues/1",
            state: "open",
            comments: 0,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          }),
          { status: 200 },
        );
      });
      const customFetcherC = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith("/repos/TestOrg/CacheIsolationB")) {
          return new Response(
            JSON.stringify({
              id: 7001,
              name: "CacheIsolationB",
              full_name: "TestOrg/CacheIsolationB",
              html_url: "https://github.com/TestOrg/CacheIsolationB",
              private: true,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ message: "should not be reached" }), { status: 500 });
      });

      expect(
        await fetchPublicGitHubIssueDetailWithStatus("TestOrg/CacheIsolationB", 1, customFetcherB),
      ).toMatchObject({ ok: true, detail: { issue: { title: "First fetcher B title" } } });
      expect(
        await fetchPublicGitHubIssueDetailWithStatus("TestOrg/CacheIsolationB", 1, customFetcherC),
      ).toMatchObject({ ok: false, reason: "private_or_inaccessible", status: 403 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("revalidates repository visibility against GitHub after metadata or snapshot caching and never returns private issue details", async () => {
    for (const warmMode of ["metadata", "snapshot"] as const) {
      const repoSlug = `TestOrg/VisibilityFlip-${warmMode}`;
      let repoIsPrivate = false;
      const requestedUrls: string[] = [];

      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith(`/repos/${repoSlug}`)) {
          return new Response(
            JSON.stringify({
              id: warmMode === "metadata" ? 8101 : 8102,
              name: `VisibilityFlip-${warmMode}`,
              full_name: repoSlug,
              html_url: `https://github.com/${repoSlug}`,
              private: repoIsPrivate,
            }),
            { status: 200 },
          );
        }
        if (url.includes("/issues/42")) {
          // Simulates GITHUB_PUBLIC_READ_TOKEN being able to read a newly privatized repo if unchecked.
          return new Response(
            JSON.stringify({
              id: 9942,
              number: 42,
              title: "Confidential newly-private issue",
              body: "Secret body",
              html_url: `https://github.com/${repoSlug}/issues/42`,
              state: "open",
              comments: 1,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      });

      vi.stubGlobal("fetch", fetchMock);
      try {
        if (warmMode === "metadata") {
          expect(await fetchPublicGitHubRepoMetadata(repoSlug)).toMatchObject({
            ok: true,
            repo: { private: false },
          });
        } else {
          expect(await fetchPublicGitHubRepoSnapshot(repoSlug)).toMatchObject({
            ok: true,
            repo: { private: false },
          });
        }

        // Repository changes to private within the 30-second cache TTL.
        repoIsPrivate = true;
        requestedUrls.length = 0;

        const detailResult = await fetchPublicGitHubIssueDetailWithStatus(repoSlug, 42);
        expect(detailResult).toMatchObject({
          ok: false,
          reason: "private_or_inaccessible",
          status: 403,
        });
        expect(requestedUrls).toEqual([`https://api.github.com/repos/${repoSlug}`]);
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it("preserves HTTP 429 rate-limit status when x-ratelimit-reset header is invalid or out of range", async () => {
    for (const invalidReset of ["999999999999999999", "1e20", "invalid", "-10", "0"]) {
      const fetcher = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith("/repos/TestOrg/InvalidResetRepo")) {
          return new Response(
            JSON.stringify({
              id: 8201,
              name: "InvalidResetRepo",
              full_name: "TestOrg/InvalidResetRepo",
              html_url: "https://github.com/TestOrg/InvalidResetRepo",
              private: false,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 429,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": invalidReset,
            "retry-after": "45",
          },
        });
      });

      const res = await fetchPublicGitHubIssueDetailWithStatus("TestOrg/InvalidResetRepo", 1, fetcher);
      expect(res).toMatchObject({
        ok: false,
        reason: "rate_limited",
        status: 429,
        retryAfterSeconds: 45,
        rateLimitResetAt: null,
      });
    }

    const validResetFetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 429,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": "1765280000",
          },
        }),
    );
    expect(await fetchPublicGitHubRepoMetadata("TestOrg/ValidResetRepo", validResetFetcher)).toMatchObject({
      ok: false,
      reason: "rate_limited",
      status: 429,
      rateLimitResetAt: "2025-12-09T11:33:20.000Z",
    });
  });
});
