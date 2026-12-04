import { describe, expect, it, vi } from "vitest";
import {
  fetchPublicGitHubIssueDetail,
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
    expect(snapshot.repo).toBeNull();
    expect(snapshot.issues).toEqual([]);

    const detail = await fetchPublicGitHubIssueDetail("SecretOrg/PrivateRepo", 1, fetcher);
    expect(detail).toBeNull();
  });
});
