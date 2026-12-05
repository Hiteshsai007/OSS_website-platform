import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
import { getContributorRecognitionSummary } from "@/lib/contributions/recognition";
import { getVisibleContributorById } from "@/lib/contributors";
import ContributorProfilePage from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

vi.mock("@/components/layout/page-shell", () => ({
  PageShell: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));

vi.mock("@/lib/contributors", () => ({
  getVisibleContributorById: vi.fn(),
  getVisibleContributorSummaryForMetadata: vi.fn(),
}));

vi.mock("@/lib/contributions/recognition", () => ({
  getContributorRecognitionSummary: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ContributorProfilePage", () => {
  it("renders a matched visible contributor profile", async () => {
    vi.mocked(getVisibleContributorById).mockResolvedValue({
      id: "89600000-0000-4000-8000-000000000001",
      display_name: "Ada Lovelace",
      username: "ada_l",
      bio: "Open-source contributor focusing on search indexing.",
      profile_visibility: "members",
      created_at: "2026-11-10T09:00:00Z",
    });
    vi.mocked(getContributorRecognitionSummary).mockResolvedValue({
      allTimeEntry: null,
      achievements: [],
    });

    render(
      await ContributorProfilePage({
        params: Promise.resolve({ id: "89600000-0000-4000-8000-000000000001" }),
      }),
    );

    expect(screen.getByRole("heading", { level: 1, name: "Ada Lovelace" })).toBeInTheDocument();
    expect(screen.getByText("@ada_l")).toBeInTheDocument();
    expect(screen.getByText("Members directory")).toBeInTheDocument();
    expect(screen.getByText(/Open-source contributor focusing on search indexing/)).toBeInTheDocument();
  });

  it("calls notFound when the profile is private, suspended, or unavailable to the caller", async () => {
    vi.mocked(getVisibleContributorById).mockResolvedValue(null);

    await expect(
      ContributorProfilePage({
        params: Promise.resolve({ id: "89600000-0000-4000-8000-000000000002" }),
      }),
    ).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });
});
