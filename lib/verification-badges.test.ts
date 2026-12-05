import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  loadPublicVerificationBadgesMap,
  resolveMembershipBadgeFromStatus,
  resolvePrivateMembershipStatus,
} from "@/lib/verification-badges";

describe("resolveMembershipBadgeFromStatus", () => {
  const now = Date.parse("2026-12-04T12:00:00.000Z");

  it("returns member only for active non-expired memberships", () => {
    expect(
      resolveMembershipBadgeFromStatus("active", "2027-06-01T00:00:00.000Z", now),
    ).toBe("member");
    expect(resolveMembershipBadgeFromStatus("active", null, now)).toBe("member");
    expect(
      resolveMembershipBadgeFromStatus("active", "2026-12-04T11:59:59.000Z", now),
    ).toBe("none");
  });

  it("returns alumni for alumni status and none for expired, suspended, revoked, pending, or missing", () => {
    expect(resolveMembershipBadgeFromStatus("alumni", null, now)).toBe("alumni");
    expect(resolveMembershipBadgeFromStatus("expired", null, now)).toBe("none");
    expect(resolveMembershipBadgeFromStatus("suspended", null, now)).toBe("none");
    expect(resolveMembershipBadgeFromStatus("revoked", null, now)).toBe("none");
    expect(resolveMembershipBadgeFromStatus("pending", null, now)).toBe("none");
    expect(resolveMembershipBadgeFromStatus(null, null, now)).toBe("none");
  });
});

describe("resolvePrivateMembershipStatus", () => {
  const now = Date.parse("2026-12-04T12:00:00.000Z");

  it("reports expired immediately when an active membership has passed expiresAt", () => {
    expect(
      resolvePrivateMembershipStatus("active", "2026-12-04T11:00:00.000Z", now),
    ).toBe("expired");
    expect(
      resolvePrivateMembershipStatus("active", "2027-01-01T00:00:00.000Z", now),
    ).toBe("active");
    expect(resolvePrivateMembershipStatus("suspended", null, now)).toBe("suspended");
    expect(resolvePrivateMembershipStatus("revoked", null, now)).toBe("revoked");
    expect(resolvePrivateMembershipStatus("alumni", null, now)).toBe("alumni");
    expect(resolvePrivateMembershipStatus("unknown", null, now)).toBe("none");
  });
});

describe("loadPublicVerificationBadgesMap", () => {
  it("loads deduplicated public verification badges via RPC and falls back cleanly on errors", async () => {
    const id1 = "11111111-1111-4111-8111-111111111111";
    const id2 = "22222222-2222-4222-8222-222222222222";
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          user_id: id1,
          github_verified: true,
          github_username: "ada-gh",
          membership_badge: "member",
        },
        {
          user_id: id2,
          github_verified: true,
          github_username: null,
          membership_badge: "none",
        },
      ],
      error: null,
    });

    const map = await loadPublicVerificationBadgesMap(
      { rpc } as unknown as SupabaseClient,
      [id1, id1, "not-a-uuid", id2],
    );

    expect(rpc).toHaveBeenCalledWith("get_public_verification_badges", {
      p_user_ids: [id1, id2],
    });
    expect(map.get(id1)).toEqual({
      userId: id1,
      githubVerified: true,
      githubUsername: "ada-gh",
      membershipBadge: "member",
    });
    expect(map.get(id2)).toEqual({
      userId: id2,
      githubVerified: true,
      githubUsername: null,
      membershipBadge: "none",
    });

    const empty = await loadPublicVerificationBadgesMap(null, [id1]);
    expect(empty.size).toBe(0);
  });
});
