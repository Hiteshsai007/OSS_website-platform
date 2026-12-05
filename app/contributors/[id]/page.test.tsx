import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
import { getContributorRecognitionSummary } from "@/lib/contributions/recognition";
import {
  getContributorViewerContext,
  getVisibleContributorById,
} from "@/lib/contributors";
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
  getContributorViewerContext: vi.fn(),
}));

vi.mock("@/lib/contributions/recognition", () => ({
  getContributorRecognitionSummary: vi.fn(),
}));

vi.mock("@/app/contributors/[id]/actions", () => ({
  submitProfileReportAction: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ContributorProfilePage", () => {
  it("renders public allowlist fields, verified GitHub identity, club designation, projects, certificates, and report control", async () => {
    vi.mocked(getVisibleContributorById).mockResolvedValue({
      id: "89600000-0000-4000-8000-000000000001",
      display_name: "Ada Lovelace",
      username: "ada_l",
      avatar_url: null,
      bio: "Open-source contributor focusing on search indexing.",
      linkedin_url: "https://www.linkedin.com/in/ada-l",
      portfolio_url: "https://ada.example.org",
      skills: ["Rust", "TypeScript"],
      profile_visibility: "members",
      created_at: "2026-11-10T09:00:00Z",
      github_username: "ada-gh",
      github_profile_url: "https://github.com/ada-gh",
      github_verified_at: "2026-11-12T10:00:00Z",
      is_active_club_member: true,
      designations: [{ role_key: "tech_lead", role_name: "Tech Lead" }],
      projects: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          slug: "oss-indexer",
          title: "OSS Indexer",
          summary: "Fast repository search engine.",
          role: "lead",
          status: "active",
        },
      ],
      certificates: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          certificate_number: "OSS-2026-0042",
          event_title: "Rust Systems Workshop",
          event_starts_at: "2026-11-20T09:00:00Z",
          issued_at: "2026-11-21T09:00:00Z",
          template_title: "Certificate of Excellence",
          issuer_name: "Open Source Software Club",
        },
      ],
    });
    vi.mocked(getContributorRecognitionSummary).mockResolvedValue({
      allTimeEntry: null,
      achievements: [],
    });
    vi.mocked(getContributorViewerContext).mockResolvedValue({
      viewerId: "89600000-0000-4000-8000-000000000099",
      canReport: true,
    });

    render(
      await ContributorProfilePage({
        params: Promise.resolve({ id: "ada_l" }),
      }),
    );

    expect(screen.getByRole("heading", { level: 1, name: "Ada Lovelace" })).toBeInTheDocument();
    expect(screen.getByText("@ada_l")).toBeInTheDocument();
    expect(screen.getByText("Members directory")).toBeInTheDocument();
    expect(screen.getByText("Tech Lead")).toBeInTheDocument();
    expect(screen.getByText("OSS Club Member")).toBeInTheDocument();
    expect(screen.getByText("GitHub Verified")).toBeInTheDocument();
    expect(screen.getByText(/GitHub: @ada-gh/)).toBeInTheDocument();
    expect(screen.getByText("OSS Indexer")).toBeInTheDocument();
    expect(screen.getByText("Certificate of Excellence")).toBeInTheDocument();
    expect(screen.getByText("OSS-2026-0042")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /report profile/i })).toBeInTheDocument();
  });

  it("hides report control when the contributor views their own profile", async () => {
    vi.mocked(getVisibleContributorById).mockResolvedValue({
      id: "89600000-0000-4000-8000-000000000001",
      display_name: "Ada Lovelace",
      username: "ada_l",
      avatar_url: null,
      bio: "Bio text",
      linkedin_url: null,
      portfolio_url: null,
      skills: [],
      profile_visibility: "public",
      created_at: "2026-11-10T09:00:00Z",
      github_username: null,
      github_profile_url: null,
      github_verified_at: null,
      is_active_club_member: false,
      designations: [],
      projects: [],
      certificates: [],
    });
    vi.mocked(getContributorRecognitionSummary).mockResolvedValue({
      allTimeEntry: null,
      achievements: [],
    });
    vi.mocked(getContributorViewerContext).mockResolvedValue({
      viewerId: "89600000-0000-4000-8000-000000000001",
      canReport: true,
    });

    render(
      await ContributorProfilePage({
        params: Promise.resolve({ id: "ada_l" }),
      }),
    );

    expect(screen.queryByRole("button", { name: /report profile/i })).not.toBeInTheDocument();
  });

  it("calls notFound when the profile is private, suspended, hidden, or unavailable to the caller", async () => {
    vi.mocked(getVisibleContributorById).mockResolvedValue(null);

    await expect(
      ContributorProfilePage({
        params: Promise.resolve({ id: "89600000-0000-4000-8000-000000000002" }),
      }),
    ).rejects.toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });
});
