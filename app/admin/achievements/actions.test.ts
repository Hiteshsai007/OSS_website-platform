import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
const requireAchievementsManagerMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

vi.mock("@/lib/auth/require-achievements-manager", () => ({
  requireAchievementsManager: () => requireAchievementsManagerMock(),
}));

import {
  awardManualAchievementAction,
  recalculateLeaderboardNowAction,
  revokeUserAchievementAction,
  saveAchievementDefinitionAction,
} from "./actions";

describe("admin achievements & leaderboard actions", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    revalidatePathMock.mockReset();
    requireAchievementsManagerMock.mockResolvedValue({
      supabase: { rpc: rpcMock },
      canManageAchievements: true,
      canManageLeaderboard: true,
    });
  });

  it("blocks definition save when caller lacks achievements.manage permission", async () => {
    requireAchievementsManagerMock.mockResolvedValueOnce({
      supabase: { rpc: rpcMock },
      canManageAchievements: false,
      canManageLeaderboard: true,
    });

    const formData = new FormData();
    formData.set("slug", "test-badge");
    const result = await saveAchievementDefinitionAction(null, {}, formData);
    expect(result.error).toContain("permission");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("creates an automated achievement definition with rule_key and threshold", async () => {
    rpcMock.mockResolvedValueOnce({ data: "def-1", error: null });

    const formData = new FormData();
    formData.set("slug", "ten-merged-prs");
    formData.set("title", "Ten Merged PRs");
    formData.set("description", "Merged ten verified pull requests across club repositories.");
    formData.set("category", "code");
    formData.set("awardSource", "automated");
    formData.set("criteriaSummary", "At least 10 merged pull requests.");
    formData.set("ruleMetric", "merged_pr_count");
    formData.set("ruleThreshold", "10");
    formData.set("badgeIcon", "git-pull-request");
    formData.set("badgeTone", "success");
    formData.set("defaultVisibility", "public");
    formData.set("isActive", "on");

    const result = await saveAchievementDefinitionAction(null, {}, formData);
    expect(result.success).toBe("Achievement definition created.");
    expect(rpcMock).toHaveBeenCalledWith(
      "upsert_achievement_definition",
      expect.objectContaining({
        p_slug: "ten-merged-prs",
        p_rule_key: "merged_pr_count:10",
        p_rule_threshold: 10,
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/achievements");
  });

  it("awards a manual achievement and revalidates contributor profile", async () => {
    rpcMock.mockResolvedValueOnce({ data: "award-1", error: null });

    const formData = new FormData();
    formData.set("achievementId", "11111111-1111-4111-8111-111111111111");
    formData.set("targetUserId", "22222222-2222-4222-8222-222222222222");
    formData.set("description", "Guided new contributors through their first pull requests.");
    formData.set("evidenceUrl", "https://github.com/org/repo/pull/42");
    formData.set("visibility", "public");

    const result = await awardManualAchievementAction({}, formData);
    expect(result.success).toContain("awarded");
    expect(rpcMock).toHaveBeenCalledWith(
      "award_manual_achievement",
      expect.objectContaining({
        p_target_user_id: "22222222-2222-4222-8222-222222222222",
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith(
      "/contributors/22222222-2222-4222-8222-222222222222",
    );
  });

  it("requires a substantive reason before revoking an achievement", async () => {
    const formData = new FormData();
    formData.set("awardId", "11111111-1111-4111-8111-111111111111");
    formData.set("reason", "bad");
    const result = await revokeUserAchievementAction({}, formData);
    expect(result.error).toContain("5 characters");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("triggers manual leaderboard recalculation for authorized leaders", async () => {
    rpcMock.mockResolvedValueOnce({
      data: { inserted_events: 5, awarded_achievements: 1 },
      error: null,
    });

    const result = await recalculateLeaderboardNowAction({});
    expect(result.success).toContain("5 new verified events");
    expect(rpcMock).toHaveBeenCalledWith(
      "recalculate_contribution_scores_and_snapshots",
      expect.objectContaining({ p_trigger_source: "manual_admin" }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/leaderboard");
  });
});
