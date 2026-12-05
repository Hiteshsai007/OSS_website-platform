import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ParticipationReviewClient } from "./participation-review-client";

const mockReviewAction = vi.fn<
  (input: unknown) => Promise<{ status: "success"; message: string }>
>(async () => ({
  status: "success",
  message: "Saved.",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

vi.mock("@/app/dashboard/projects/[projectId]/requests/actions", () => ({
  reviewProjectParticipationRequestAction: (input: unknown) =>
    mockReviewAction(input),
}));

const SAMPLE_REQUEST = {
  id: "78200000-0000-4000-8000-000000000001",
  projectId: "78100000-0000-4000-8000-000000000001",
  userId: "78000000-0000-4000-8000-000000000003",
  applicantDisplayName: "Applicant Cara",
  applicantGithubUsername: "applicant-cara",
  status: "submitted" as const,
  desiredRole: "maintainer" as const,
  assignedRole: null,
  motivation:
    "I have contributed PostgreSQL migrations and UI components and want to join.",
  skills: ["TypeScript", "PostgreSQL"],
  availability: "5 hours/week",
  portfolioUrl: "https://github.com/applicant-cara",
  reviewerId: null,
  reviewerDisplayName: null,
  reviewNotes: null,
  reviewedAt: null,
  withdrawnAt: null,
  version: 1,
  createdAt: "2026-12-04T00:00:00Z",
  updatedAt: "2026-12-04T00:00:00Z",
  history: [
    {
      id: "78300000-0000-4000-8000-000000000001",
      requestId: "78200000-0000-4000-8000-000000000001",
      fromStatus: null,
      toStatus: "submitted" as const,
      note: "Submitted participation request.",
      changedAt: "2026-12-04T00:00:00Z",
    },
  ],
};

describe("ParticipationReviewClient", () => {
  it("disables maintainer option when reviewer cannot assign maintainer role", () => {
    render(
      <ParticipationReviewClient
        activeStatus={null}
        canAssignMaintainer={false}
        pagination={{ page: 1, pageSize: 20, totalCount: 1, totalPages: 1 }}
        projectId={SAMPLE_REQUEST.projectId}
        projectSlug="oss-portal"
        projectTitle="OSS Portal"
        requests={[SAMPLE_REQUEST]}
      />,
    );

    const select = screen.getByLabelText(/role on approval/i) as HTMLSelectElement;
    expect(select.value).toBe("contributor");
    const maintainerOption = Array.from(select.options).find(
      (opt) => opt.value === "maintainer",
    );
    expect(maintainerOption?.disabled).toBe(true);
  });

  it("blocks rejection confirmation submission when review notes are missing", () => {
    mockReviewAction.mockClear();
    render(
      <ParticipationReviewClient
        activeStatus={null}
        canAssignMaintainer={true}
        pagination={{ page: 1, pageSize: 20, totalCount: 1, totalPages: 1 }}
        projectId={SAMPLE_REQUEST.projectId}
        projectSlug="oss-portal"
        projectTitle="OSS Portal"
        requests={[SAMPLE_REQUEST]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /reject request/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm rejection/i }));

    expect(
      screen.getByText(/provide at least 5 characters of review feedback/i),
    ).toBeTruthy();
    expect(mockReviewAction).not.toHaveBeenCalled();
  });

  it("does not render unsafe non-https portfolio URLs as links", () => {
    render(
      <ParticipationReviewClient
        activeStatus={null}
        canAssignMaintainer={true}
        pagination={{ page: 1, pageSize: 20, totalCount: 1, totalPages: 1 }}
        projectId={SAMPLE_REQUEST.projectId}
        projectSlug="oss-portal"
        projectTitle="OSS Portal"
        requests={[
          {
            ...SAMPLE_REQUEST,
            portfolioUrl: "javascript:alert(1)",
          },
        ]}
      />,
    );

    expect(screen.queryByText(/javascript:alert/i)).toBeNull();
  });
});
