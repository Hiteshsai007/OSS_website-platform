import { describe, expect, it } from "vitest";
import {
  assignLeadershipInputSchema,
  leadershipRoleKeys,
  userPermissionInputSchema,
} from "./governance-schema";

const validUserId = "31000000-0000-4000-8000-000000000001";

describe("assignLeadershipInputSchema", () => {
  it("accepts valid leadership designations and rejects the general member role", () => {
    for (const role of leadershipRoleKeys) {
      expect(assignLeadershipInputSchema.safeParse({
        user_id: validUserId,
        role_key: role,
      }).success).toBe(true);
    }

    expect(assignLeadershipInputSchema.safeParse({
      user_id: validUserId,
      role_key: "member",
    }).success).toBe(false);
  });

  it("rejects invalid user identifiers", () => {
    expect(assignLeadershipInputSchema.safeParse({
      user_id: "not-a-uuid",
      role_key: "tech_lead",
    }).success).toBe(false);
  });
});

describe("userPermissionInputSchema", () => {
  it("accepts grant, deny, and clear modes", () => {
    for (const mode of ["grant", "deny", "clear"] as const) {
      expect(userPermissionInputSchema.safeParse({
        user_id: validUserId,
        permission_key: "audit.read",
        mode,
      }).success).toBe(true);
    }
  });

  it("rejects unknown modes or empty permission keys", () => {
    expect(userPermissionInputSchema.safeParse({
      user_id: validUserId,
      permission_key: "",
      mode: "grant",
    }).success).toBe(false);
    expect(userPermissionInputSchema.safeParse({
      user_id: validUserId,
      permission_key: "audit.read",
      mode: "elevate",
    }).success).toBe(false);
  });
});
