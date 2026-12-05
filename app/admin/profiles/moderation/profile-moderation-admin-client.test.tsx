import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileModerationAdminClient } from "@/app/admin/profiles/moderation/profile-moderation-admin-client";
import type { ModeratorProfileAppealItem } from "@/lib/contributors";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/app/admin/profiles/moderation/actions", () => ({
  applyProfileModerationAction: vi.fn(),
  reviewProfileAppealAction: vi.fn(),
  updateProfileReportStatusAction: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

const appeals: ModeratorProfileAppealItem[] = [
  {
    id: "44444444-4444-4444-8444-444444444444",
    moderationActionId: "55555555-5555-4555-8555-555555555555",
    appellantId: "user-1",
    appellantName: "Contributor One",
    originalModeratorId: "mod-self",
    originalModeratorName: "Moderator Alpha",
    appealStatement: "Please review my verified club affiliation.",
    status: "pending",
    reviewerId: null,
    reviewerName: null,
    reviewDecisionNotes: null,
    reviewedAt: null,
    createdAt: "2026-12-04T11:00:00Z",
    actionType: "hide_profile",
    actionRedactedFields: [],
    actionReason: "Impersonation report under review.",
    actionUserNotice: "Your profile has been temporarily hidden for 72 hours.",
    actionExpiresAt: "2026-12-07T11:00:00Z",
    actionCreatedAt: "2026-12-04T10:00:00Z",
    actionReportId: "99999999-9999-4999-8999-999999999999",
    reportCategory: "impersonation",
    reportDetails: "Claims faculty coordinator title.",
    reportEvidenceUrls: ["https://example.org/proof"],
    reportEvidenceSnapshot: { display_name: "Contributor One" },
    canCurrentModeratorReview: false,
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    moderationActionId: "77777777-7777-4777-8777-777777777777",
    appellantId: "user-2",
    appellantName: "Contributor Two",
    originalModeratorId: "mod-other",
    originalModeratorName: "Moderator Beta",
    appealStatement: "I removed the misleading link from my portfolio.",
    status: "pending",
    reviewerId: null,
    reviewerName: null,
    reviewDecisionNotes: null,
    reviewedAt: null,
    createdAt: "2026-12-04T11:05:00Z",
    actionType: "redact_fields",
    actionRedactedFields: ["bio", "links"],
    actionReason: "Misleading external link.",
    actionUserNotice: "Your bio and links were temporarily redacted.",
    actionExpiresAt: null,
    actionCreatedAt: "2026-12-04T10:30:00Z",
    actionReportId: null,
    reportCategory: null,
    reportDetails: null,
    reportEvidenceUrls: [],
    reportEvidenceSnapshot: null,
    canCurrentModeratorReview: true,
  },
];

describe("ProfileModerationAdminClient", () => {
  it("shows original action context, linked report evidence, and enforces separation of duties on appeals", () => {
    render(
      <ProfileModerationAdminClient
        mfaVerified={true}
        reports={[]}
        appeals={appeals}
        actions={[]}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /appeals queue/i }));

    expect(
      screen.getByText(/separation of duties: because you issued the original/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/impersonation report under review/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/linked report #99999999-9999-4999-8999-999999999999/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /review appeal independently/i }),
    ).toBeEnabled();
  });

  it("shows MFA warning banner and disables independent review when AAL2 is inactive", () => {
    render(
      <ProfileModerationAdminClient
        mfaVerified={false}
        reports={[]}
        appeals={appeals}
        actions={[]}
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
