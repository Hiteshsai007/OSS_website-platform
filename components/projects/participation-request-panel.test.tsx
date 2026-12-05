import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ParticipationRequestPanel } from "./participation-request-panel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

vi.mock("@/app/projects/participation-actions", () => ({
  submitProjectParticipationRequestAction: vi.fn(async () => ({
    status: "success",
    message: "Participation request submitted.",
  })),
  withdrawProjectParticipationRequestAction: vi.fn(async () => ({
    status: "success",
    message: "Participation request withdrawn.",
  })),
}));

const BASE_PROPS = {
  projectId: "78100000-0000-0000-0000-000000000001",
  projectSlug: "oss-portal",
  projectTitle: "OSS Portal",
  projectStatus: "active",
  projectVisibility: "public",
};

describe("ParticipationRequestPanel", () => {
  it("prompts unauthenticated visitors to sign in", () => {
    render(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        viewer={{
          authenticated: false,
          emailVerified: false,
          activeMembershipRole: null,
          canReviewRequests: false,
          activeRequest: null,
        }}
      />,
    );

    const link = screen.getByRole("link", {
      name: /sign in to request participation/i,
    });
    expect(link.getAttribute("href")).toBe(
      "/login?next=%2Fprojects%2Foss-portal",
    );
  });

  it("shows active membership badge and reviewer queue link for project leads", () => {
    render(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        viewer={{
          authenticated: true,
          emailVerified: true,
          activeMembershipRole: "lead",
          canReviewRequests: true,
          activeRequest: null,
        }}
      />,
    );

    expect(screen.getByText("Project lead")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /review join requests/i }).getAttribute("href"),
    ).toBe(`/dashboard/projects/${BASE_PROPS.projectId}/requests`);
    expect(
      screen.queryByRole("button", { name: /request to participate/i }),
    ).toBeNull();
  });

  it("shows ineligible notice for archived projects", () => {
    render(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        projectStatus="archived"
        viewer={{
          authenticated: true,
          emailVerified: true,
          activeMembershipRole: null,
          canReviewRequests: false,
          activeRequest: null,
        }}
      />,
    );

    expect(
      screen.getByText(/not currently accepting new participation requests/i),
    ).toBeTruthy();
  });

  it("opens participation request form for eligible verified contributors", () => {
    render(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        viewer={{
          authenticated: true,
          emailVerified: true,
          activeMembershipRole: null,
          canReviewRequests: false,
          activeRequest: null,
        }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /request to participate/i }),
    );
    expect(screen.getByLabelText(/why do you want to join/i)).toBeTruthy();
    expect(screen.getByLabelText(/desired role/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /submit request/i }),
    ).toBeTruthy();
  });

  it("renders active request status with two-step withdraw confirmation and shows new requests after re-apply", async () => {
    const { rerender } = render(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        viewer={{
          authenticated: true,
          emailVerified: true,
          activeMembershipRole: null,
          canReviewRequests: false,
          activeRequest: {
            id: "78200000-0000-4000-8000-000000000001",
            status: "submitted",
            desiredRole: "contributor",
            version: 1,
            createdAt: "2026-12-04T00:00:00Z",
          },
        }}
      />,
    );

    expect(screen.getByText("Submitted")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /withdraw request/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm withdraw/i }));

    rerender(
      <ParticipationRequestPanel
        {...BASE_PROPS}
        viewer={{
          authenticated: true,
          emailVerified: true,
          activeMembershipRole: null,
          canReviewRequests: false,
          activeRequest: {
            id: "78200000-0000-4000-8000-000000000002",
            status: "under_review",
            desiredRole: "maintainer",
            version: 2,
            createdAt: "2026-12-04T01:00:00Z",
          },
        }}
      />,
    );

    expect(await screen.findByText("Under review")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /withdraw request/i }),
    ).toBeTruthy();
  });
});
