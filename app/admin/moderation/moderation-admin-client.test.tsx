import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModerationAdminClient } from "@/app/admin/moderation/moderation-admin-client";
import type { ModeratorAppealItem } from "@/lib/community/discussions";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/app/admin/moderation/actions", () => ({
  applyCommunityModerationAction: vi.fn(),
  reviewCommunityAppealAction: vi.fn(),
  updateCommunityReportStatusAction: vi.fn(),
  upsertCommunityChannelAction: vi.fn(),
}));

const appeals: ModeratorAppealItem[] = [
  {
    id: "44444444-4444-4444-8444-444444444444",
    moderationActionId: "55555555-5555-4555-8555-555555555555",
    appellantId: "user-1",
    appellantName: "Contributor One",
    originalModeratorId: "mod-self",
    originalModeratorName: "Moderator Alpha",
    appealStatement: "Please reconsider hiding my post.",
    status: "pending",
    reviewerId: null,
    reviewerName: null,
    reviewDecisionNotes: null,
    reviewedAt: null,
    createdAt: "2026-12-04T11:00:00Z",
    canCurrentModeratorReview: false,
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    moderationActionId: "77777777-7777-4777-8777-777777777777",
    appellantId: "user-2",
    appellantName: "Contributor Two",
    originalModeratorId: "mod-other",
    originalModeratorName: "Moderator Beta",
    appealStatement: "Requesting an independent second look.",
    status: "pending",
    reviewerId: null,
    reviewerName: null,
    reviewDecisionNotes: null,
    reviewedAt: null,
    createdAt: "2026-12-04T11:05:00Z",
    canCurrentModeratorReview: true,
  },
];

describe("ModerationAdminClient", () => {
  it("enforces separation-of-duties notice for own decisions and enables independent review for others", () => {
    render(
      <ModerationAdminClient
        mfaVerified={true}
        reports={[]}
        actions={[]}
        appeals={appeals}
        channels={[]}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /appeals queue/i }));

    expect(
      screen.getByText(/separation of duties: because you issued the original/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /review appeal independently/i }),
    ).toBeEnabled();
  });

  it("shows MFA warning banner and disables appeal review when AAL2 is not active", () => {
    render(
      <ModerationAdminClient
        mfaVerified={false}
        reports={[]}
        actions={[]}
        appeals={appeals}
        channels={[]}
      />,
    );

    expect(
      screen.getByText(/mfa verification required for enforcement actions/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /appeals queue/i }));
    expect(
      screen.getByRole("button", { name: /review appeal independently/i }),
    ).toBeDisabled();
  });
});
