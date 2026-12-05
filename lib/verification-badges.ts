import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const publicMembershipBadges = ["member", "alumni", "none"] as const;
export type PublicMembershipBadge = (typeof publicMembershipBadges)[number];

export const privateMembershipStatuses = [
  "active",
  "alumni",
  "pending",
  "approved",
  "expired",
  "suspended",
  "revoked",
  "rejected",
  "withdrawn",
  "none",
] as const;
export type PrivateMembershipStatus = (typeof privateMembershipStatuses)[number];

export const publicVerificationBadgeRowSchema = z.object({
  user_id: z.string().uuid(),
  github_verified: z.boolean(),
  github_username: z.string().nullable(),
  membership_badge: z.enum(publicMembershipBadges),
});

export interface PublicVerificationBadges {
  userId: string;
  githubVerified: boolean;
  githubUsername: string | null;
  membershipBadge: PublicMembershipBadge;
}

export const EMPTY_VERIFICATION_BADGES: Omit<PublicVerificationBadges, "userId"> = {
  githubVerified: false,
  githubUsername: null,
  membershipBadge: "none",
};

/**
 * Resolves a public-safe membership badge from an internal membership record.
 * Active membership expires immediately once `expiresAt <= nowMs`; non-active,
 * non-alumni transitions (`expired`, `suspended`, `revoked`, `pending`, etc.)
 * always collapse to `"none"` on public surfaces.
 */
export function resolveMembershipBadgeFromStatus(
  status: string | null | undefined,
  expiresAt?: string | null,
  nowMs: number = Date.now(),
): PublicMembershipBadge {
  if (status === "active") {
    if (expiresAt) {
      const parsed = Date.parse(expiresAt);
      if (Number.isFinite(parsed) && parsed <= nowMs) {
        return "none";
      }
    }
    return "member";
  }
  if (status === "alumni") {
    return "alumni";
  }
  return "none";
}

/**
 * Resolves the private self-view membership status for authenticated account views,
 * reflecting immediate expiration when an `active` record has passed `expiresAt`.
 */
export function resolvePrivateMembershipStatus(
  status: string | null | undefined,
  expiresAt?: string | null,
  nowMs: number = Date.now(),
): PrivateMembershipStatus {
  if (!status || !(privateMembershipStatuses as readonly string[]).includes(status)) {
    return "none";
  }
  if (status === "active" && expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed) && parsed <= nowMs) {
      return "expired";
    }
  }
  return status as PrivateMembershipStatus;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadPublicVerificationBadgesMap(
  supabase: SupabaseClient | null,
  userIds: string[],
): Promise<Map<string, PublicVerificationBadges>> {
  const map = new Map<string, PublicVerificationBadges>();
  if (!supabase) return map;

  const uniqueIds = Array.from(
    new Set(userIds.filter((id) => UUID_PATTERN.test(id))),
  ).slice(0, 200);

  if (uniqueIds.length === 0) return map;

  try {
    const { data, error } = await supabase.rpc("get_public_verification_badges", {
      p_user_ids: uniqueIds,
    });
    if (error || !data) {
      if (error) {
        console.warn("Failed to load public verification badges:", error.code ?? error.message);
      }
      return map;
    }

    const parsed = z.array(publicVerificationBadgeRowSchema).safeParse(data);
    if (!parsed.success) {
      console.warn("Invalid public verification badges payload:", parsed.error.issues[0]?.message ?? "schema mismatch");
      return map;
    }

    for (const row of parsed.data) {
      map.set(row.user_id, {
        userId: row.user_id,
        githubVerified: row.github_verified,
        githubUsername: row.github_username,
        membershipBadge: row.membership_badge,
      });
    }
  } catch (err) {
    console.warn(
      "Unexpected error loading public verification badges:",
      err instanceof Error ? err.message : "unknown error",
    );
    return map;
  }

  return map;
}
