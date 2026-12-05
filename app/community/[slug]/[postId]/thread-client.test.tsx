import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { CommunityThreadClient } from "@/app/community/[slug]/[postId]/thread-client";
import type { CommunityThreadView } from "@/lib/community/discussions";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

const mockAccept = vi.fn();
const mockReport = vi.fn();
vi.mock("@/app/community/actions", () => ({
  acceptCommunityQaAnswerAction: (...args: unknown[]) => mockAccept(...args),
  createCommunityCommentAction: vi.fn(),
  editCommunityCommentAction: vi.fn(),
  editCommunityPostAction: vi.fn(),
  submitCommunityReportAction: (...args: unknown[]) => mockReport(...args),
}));

const baseView: CommunityThreadView = {
  channel: {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "help-qa",
    title: "Technical Q&A",
    description: "Ask technical questions.",
    visibility: "public",
    channelKind: "qa",
    editWindowMinutes: 60,
    isLocked: false,
    isArchived: false,
    displayOrder: 1,
    postCount: 1,
  },
  post: {
    id: "22222222-2222-4222-8222-222222222222",
    channelId: "11111111-1111-4111-8111-111111111111",
    author: { id: "user-author", displayName: "Ada Lovelace", username: "ada" },
    postType: "question",
    title: "How do I squash git commits?",
    bodyMarkdown: "Looking for safe rebase instructions.",
    isPinned: false,
    isLocked: false,
    acceptedCommentId: null,
    moderationStatus: "visible",
    editedAt: "2026-12-04T10:15:00Z",
    createdAt: "2026-12-04T10:00:00Z",
    updatedAt: "2026-12-04T10:15:00Z",
    commentCount: 1,
    canEdit: true,
    editHistory: [
      {
        id: 1,
        targetType: "post",
        targetId: "22222222-2222-4222-8222-222222222222",
        previousTitle: "Git squash?",
        previousBodyMarkdown: "Original draft body",
        editedAt: "2026-12-04T10:15:00Z",
      },
    ],
  },
  comments: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      postId: "22222222-2222-4222-8222-222222222222",
      parentCommentId: null,
      author: { id: "user-helper", displayName: "Linus", username: "linus" },
      bodyMarkdown: "Use `git rebase -i origin/main`.",
      moderationStatus: "visible",
      editedAt: null,
      createdAt: "2026-12-04T10:20:00Z",
      updatedAt: "2026-12-04T10:20:00Z",
      canEdit: false,
      editHistory: [],
    },
  ],
  viewerId: "user-author",
  canPost: true,
  canAcceptAnswer: true,
  isModerator: false,
  activeMuteExpiresAt: null,
};

describe("CommunityThreadClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reveals edit history revisions and lets question authors accept an answer", async () => {
    mockAccept.mockResolvedValue({ ok: true, message: "Accepted answer updated." });

    render(<CommunityThreadClient view={baseView} />);

    expect(screen.getByText("Q&A Question")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /view edit history/i }));
    expect(screen.getByText("Original draft body")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /accept answer/i }));
    await waitFor(() => {
      expect(mockAccept).toHaveBeenCalledWith({
        postId: baseView.post.id,
        channelSlug: "help-qa",
        commentId: baseView.comments[0].id,
      });
    });
  });

  it("allows submitting a private report against another user's comment", async () => {
    mockReport.mockResolvedValue({
      ok: true,
      message: "Report received privately by the moderation team.",
    });

    render(<CommunityThreadClient view={baseView} />);

    fireEvent.click(screen.getByRole("button", { name: /^report$/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/explain why this violates/i),
      { target: { value: "This reply contains spam promotion links." } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: /submit private report/i }),
    );

    await waitFor(() => {
      expect(mockReport).toHaveBeenCalledWith({
        targetType: "comment",
        targetId: baseView.comments[0].id,
        category: "spam",
        details: "This reply contains spam promotion links.",
      });
    });
  });
});
