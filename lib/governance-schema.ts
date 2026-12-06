import { z } from "zod";

export const leadershipRoleKeys = [
  "president",
  "vice_president",
  "secretary",
  "joint_secretary",
  "tech_lead",
  "faculty_coordinator",
] as const;

export const activeRoleSummarySchema = z.object({
  assignment_id: z.string().uuid(),
  role_key: z.string(),
  role_name: z.string(),
  assigned_at: z.string(),
});

export const permissionOverrideSummarySchema = z.object({
  permission_key: z.string(),
  effect: z.enum(["grant", "deny"]),
  granted_at: z.string(),
});

export const adminUserRowSchema = z.object({
  user_id: z.string().uuid(),
  email: z.string().nullable(),
  display_name: z.string().nullable(),
  email_verified: z.boolean(),
  student_verified_at: z.string().nullable(),
  github_username: z.string().nullable(),
  membership_status: z.string().nullable(),
  active_roles: z.array(activeRoleSummarySchema),
  permission_overrides: z.array(permissionOverrideSummarySchema),
  created_at: z.string(),
});

export const permissionOverrideHistorySchema = z.object({
  user_id: z.string().uuid(),
  user_email: z.string().nullable(),
  user_display_name: z.string().nullable(),
  permission_key: z.string(),
  effect: z.enum(["grant", "deny"]),
  granted_at: z.string(),
  revoked_at: z.string().nullable(),
});

export const governanceRoleSchema = z.object({
  role_id: z.number().int(),
  role_key: z.string(),
  role_name: z.string(),
  permissions: z.array(z.string()),
});

export const governancePermissionSchema = z.object({
  permission_key: z.string(),
  description: z.string().nullable(),
});

export const leadershipAssignmentRowSchema = z.object({
  assignment_id: z.string().uuid(),
  user_id: z.string().uuid().nullable(),
  user_email: z.string().nullable(),
  user_display_name: z.string().nullable(),
  role_key: z.string(),
  role_name: z.string(),
  assigned_by: z.string().uuid().nullable(),
  assigned_by_name: z.string().nullable(),
  assigned_at: z.string(),
  revoked_by: z.string().uuid().nullable(),
  revoked_by_name: z.string().nullable(),
  revoked_at: z.string().nullable(),
});

export const auditLogRowSchema = z.object({
  audit_id: z.number().int(),
  actor_id: z.string().uuid().nullable(),
  actor_email: z.string().nullable(),
  actor_display_name: z.string().nullable(),
  action: z.string(),
  target_type: z.string().nullable(),
  target_id: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});

export const assignLeadershipInputSchema = z.object({
  user_id: z.string().uuid("Select a valid user account."),
  role_key: z.enum(leadershipRoleKeys, {
    message: "Select a valid leadership role.",
  }),
});

export const userPermissionInputSchema = z.object({
  user_id: z.string().uuid("Select a valid user account."),
  permission_key: z.string().trim().min(1, "Select a permission.").max(100),
  mode: z.enum(["grant", "deny", "clear"], {
    message: "Choose grant, deny, or clear override.",
  }),
});

export type AdminUserRow = z.infer<typeof adminUserRowSchema>;
export type GovernanceRole = z.infer<typeof governanceRoleSchema>;
export type GovernancePermission = z.infer<typeof governancePermissionSchema>;
export type LeadershipAssignmentRow = z.infer<typeof leadershipAssignmentRowSchema>;
export type AuditLogRow = z.infer<typeof auditLogRowSchema>;
