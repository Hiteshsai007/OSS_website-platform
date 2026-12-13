import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({
    title,
    description,
    children,
  }: {
    title: string;
    description: string;
    children?: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </main>
  ),
}));
import RepositoryBoardPage from "./page";
import {
  listAllRepositoryIssuesWithCounts,
  resolveRepositoryWorkspaceWithStatus,
} from "@/lib/issues/live-workspace-fallback";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/layout/site-header", () => ({
  SiteHeader: () => <header data-testid="site-header" />,
}));

vi.mock("@/components/layout/site-footer", () => ({
  SiteFooter: () => <footer data-testid="site-footer" />,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/issues/live-workspace-fallback", () => ({
  resolveRepositoryWorkspaceWithStatus: vi.fn(),
  listAllRepositoryIssuesWithCounts: vi.fn(),
}));

describe("RepositoryBoardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createSupabaseServerClient).mockResolvedValue({} as never);
    vi.mocked(listAllRepositoryIssuesWithCounts).mockResolvedValue({
      issues: [],
      total: 0,
      openCount: 0,
      closedCount: 0,
      usingLiveFallback: false,
      livePartialResults: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders an explicit database error view instead of 404 when board settings fail to load", async () => {
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "db_error",
      setupIssue: null,
      message: "statement timeout",
      projectSlug: "bullbridge",
    });

    render(
      await RepositoryBoardPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "bullbridge" }),
      }),
    );

    expect(resolveRepositoryWorkspaceWithStatus).toHaveBeenCalledWith(
      expect.anything(),
      "bullbridge",
      "bullbridge",
      { requireBoardSettings: true },
    );
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: /Unable to load repository board settings/i })).toBeInTheDocument();
    expect(screen.getByText(/Database query failed/i)).toBeInTheDocument();
  });

  it("calls notFound when the repository workspace is genuinely missing", async () => {
    vi.mocked(resolveRepositoryWorkspaceWithStatus).mockResolvedValue({
      ok: false,
      reason: "not_found",
      projectSlug: "bullbridge",
    });

    await expect(
      RepositoryBoardPage({
        params: Promise.resolve({ slug: "bullbridge", repo: "missing" }),
      }),
    ).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });
});
