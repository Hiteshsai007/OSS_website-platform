import { describe, expect, it, vi } from "vitest";
import {
  fetchPublicGitHubIssueDetail,
  fetchPublicGitHubPullRequests,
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
});
