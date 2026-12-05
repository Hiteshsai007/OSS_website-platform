import { z } from "zod";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import {
  loadPublicVerificationBadgesMap,
  publicMembershipBadges,
} from "@/lib/verification-badges";

export type ProfileReportCategory =
  | "impersonation"
  | "misleading_information"
  | "inappropriate_content"
  | "harassment"
  | "spam"
  | "other";

export type ProfileReportStatus =
  | "open"
  | "investigating"
  | "resolved_action_taken"
  | "dismissed";

export type ProfileModerationActionType =
  | "warning"
  | "redact_fields"
  | "limit_to_members"
  | "hide_profile"
  | "suppress_directory"
  | "lift_restriction";

export type ProfileRedactableField = "bio" | "links" | "skills" | "avatar";

export type ProfileAppealStatus = "pending" | "upheld" | "overturned";

export interface ProfilePaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

const contributorDesignationSchema = z.object({
  role_key: z.string(),
  role_name: z.string(),
});

const contributorProjectSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  summary: z.string().nullable().default(""),
  role: z.string(),
  status: z.string(),
});

const contributorCertificateSchema = z.object({
  id: z.string().uuid(),
  certificate_number: z.string(),
  event_title: z.string(),
  event_starts_at: z.string(),
  issued_at: z.string(),
  template_title: z.string(),
  issuer_name: z.string(),
});

/**
 * Shared public field allowlist for contributor profile routes (/contributors/[handle|id]).
 * Deliberately excludes email, phone, attendance, registrations, student verification IDs,
 * and internal moderation data.
 */
export const visibleContributorSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().nullable(),
  username: z.string().nullable(),
  avatar_url: z.string().nullable().optional().default(null),
  bio: z.string().nullable(),
  linkedin_url: z.string().nullable().optional().default(null),
  portfolio_url: z.string().nullable().optional().default(null),
  skills: z.array(z.string()).optional().default([]),
  profile_visibility: z.enum(["public", "members"]),
  created_at: z.string(),
  github_username: z.string().nullable().optional().default(null),
  github_profile_url: z.string().nullable().optional().default(null),
  github_verified_at: z.string().nullable().optional().default(null),
  is_active_club_member: z.boolean().optional().default(false),
  membership_badge: z.enum(publicMembershipBadges).optional(),
  designations: z.array(contributorDesignationSchema).optional().default([]),
  projects: z.array(contributorProjectSchema).optional().default([]),
  certificates: z.array(contributorCertificateSchema).optional().default([]),
});

export type VisibleContributor = z.infer<typeof visibleContributorSchema>;
export type ContributorDesignation = z.infer<typeof contributorDesignationSchema>;
export type ContributorProject = z.infer<typeof contributorProjectSchema>;
export type ContributorCertificate = z.infer<typeof contributorCertificateSchema>;

const IDENTIFIER_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9][a-z0-9_-]{2,29})$/i;

function normalizeIdentifier(identifier: string): string | null {
  const cleaned = identifier.trim().toLowerCase();
  if (!cleaned || !IDENTIFIER_PATTERN.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export async function getVisibleContributorById(
  identifier: string,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
): Promise<VisibleContributor | null> {
  const normalized = normalizeIdentifier(identifier);
  if (!normalized) {
    return null;
  }

  await connection();

  return runPublicSupabaseQuery({
    fallback: null,
    operation: "Contributor profile lookup",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase.rpc(
        "get_contributor_public_profile",
        { p_identifier: normalized },
      );

      throwSupabaseQueryError("load contributor profile", error);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) return null;
      const parsed = visibleContributorSchema.parse(row);
      const badgeMap = await loadPublicVerificationBadgesMap(supabase, [parsed.id]);
      const badges = badgeMap.get(parsed.id);
      return {
        ...parsed,
        membership_badge:
          badges?.membershipBadge ??
          (parsed.is_active_club_member ? "member" : "none"),
      };
    },
  });
}

export async function getVisibleContributorSummaryForMetadata(
  identifier: string,
): Promise<VisibleContributor | null> {
  const normalized = normalizeIdentifier(identifier);
  if (!normalized) {
    return null;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase.rpc(
    "get_contributor_public_profile",
    { p_identifier: normalized },
  );

  if (error || !data) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  const parsed = visibleContributorSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

export async function getContributorViewerContext(): Promise<{
  viewerId: string | null;
  canReport: boolean;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { viewerId: null, canReport: false };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { viewerId: null, canReport: false };
  }

  return {
    viewerId: user.id,
    canReport: Boolean(user.email_confirmed_at),
  };
}

export interface UserProfileNoticeRecord {
  id: string;
  actionType: ProfileModerationActionType;
  redactedFields: ProfileRedactableField[];
  userNotice: string;
  expiresAt: string | null;
  createdAt: string;
  appeal: {
    id: string;
    appealStatement: string;
    status: ProfileAppealStatus;
    reviewDecisionNotes: string | null;
    reviewedAt: string | null;
    createdAt: string;
  } | null;
}

export interface UserProfileRestrictionRecord {
  id: string;
  moderationActionId: string;
  restrictionType:
    | "redact_fields"
    | "limit_to_members"
    | "hide_profile"
    | "suppress_directory";
  redactedFields: ProfileRedactableField[];
  status: "active" | "lifted";
  expiresAt: string | null;
  liftedAt: string | null;
  createdAt: string;
  isCurrentlyActive: boolean;
}

export interface UserSubmittedProfileReport {
  id: string;
  targetUserId: string;
  category: ProfileReportCategory;
  details: string;
  evidenceUrls: string[];
  status: ProfileReportStatus;
  resolutionSummary: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export async function getUserProfileModerationData(): Promise<{
  notices: UserProfileNoticeRecord[];
  restrictions: UserProfileRestrictionRecord[];
  reports: UserSubmittedProfileReport[];
  loadError: string | null;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      notices: [],
      restrictions: [],
      reports: [],
      loadError: "Database connection is not configured.",
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) {
    return {
      notices: [],
      restrictions: [],
      reports: [],
      loadError: `Unable to verify your session: ${userError.message}`,
    };
  }
  if (!user) {
    return { notices: [], restrictions: [], reports: [], loadError: null };
  }

  const nowMs = Date.now();
  const [actionsRes, appealsRes, restrictionsRes, reportsRes] = await Promise.all([
    supabase
      .from("profile_moderation_actions")
      .select("id, action_type, redacted_fields, user_notice, expires_at, created_at")
      .eq("target_user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("profile_moderation_appeals")
      .select("id, moderation_action_id, appeal_statement, status, review_decision_notes, reviewed_at, created_at")
      .eq("appellant_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("profile_visibility_restrictions")
      .select("id, moderation_action_id, restriction_type, redacted_fields, status, expires_at, lifted_at, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("profile_reports")
      .select("id, target_user_id, category, details, evidence_urls, status, resolution_summary, resolved_at, created_at")
      .eq("reporter_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const queryErrors = [
    actionsRes.error && `moderation notices (${actionsRes.error.message})`,
    appealsRes.error && `appeals (${appealsRes.error.message})`,
    restrictionsRes.error && `restrictions (${restrictionsRes.error.message})`,
    reportsRes.error && `submitted reports (${reportsRes.error.message})`,
  ].filter((msg): msg is string => Boolean(msg));

  const loadError =
    queryErrors.length > 0
      ? `Unable to load some profile moderation records: ${queryErrors.join("; ")}.`
      : null;

  const appealByAction = new Map<string, UserProfileNoticeRecord["appeal"]>();
  for (const row of appealsRes.data ?? []) {
    appealByAction.set(row.moderation_action_id as string, {
      id: row.id as string,
      appealStatement: row.appeal_statement as string,
      status: row.status as ProfileAppealStatus,
      reviewDecisionNotes: (row.review_decision_notes as string | null) ?? null,
      reviewedAt: (row.reviewed_at as string | null) ?? null,
      createdAt: row.created_at as string,
    });
  }

  const notices: UserProfileNoticeRecord[] = (actionsRes.data ?? []).map((row) => ({
    id: row.id as string,
    actionType: row.action_type as ProfileModerationActionType,
    redactedFields: (row.redacted_fields as ProfileRedactableField[] | null) ?? [],
    userNotice: row.user_notice as string,
    expiresAt: (row.expires_at as string | null) ?? null,
    createdAt: row.created_at as string,
    appeal: appealByAction.get(row.id as string) ?? null,
  }));

  const restrictions: UserProfileRestrictionRecord[] = (
    restrictionsRes.data ?? []
  ).map((row) => {
    const expiresAt = (row.expires_at as string | null) ?? null;
    const isCurrentlyActive =
      row.status === "active" &&
      (expiresAt === null || Date.parse(expiresAt) > nowMs);
    return {
      id: row.id as string,
      moderationActionId: row.moderation_action_id as string,
      restrictionType: row.restriction_type as UserProfileRestrictionRecord["restrictionType"],
      redactedFields: (row.redacted_fields as ProfileRedactableField[] | null) ?? [],
      status: row.status as "active" | "lifted",
      expiresAt,
      liftedAt: (row.lifted_at as string | null) ?? null,
      createdAt: row.created_at as string,
      isCurrentlyActive,
    };
  });

  const reports: UserSubmittedProfileReport[] = (reportsRes.data ?? []).map((row) => ({
    id: row.id as string,
    targetUserId: row.target_user_id as string,
    category: row.category as ProfileReportCategory,
    details: row.details as string,
    evidenceUrls: (row.evidence_urls as string[] | null) ?? [],
    status: row.status as ProfileReportStatus,
    resolutionSummary: (row.resolution_summary as string | null) ?? null,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    createdAt: row.created_at as string,
  }));

  return { notices, restrictions, reports, loadError };
}

export interface ModeratorProfileReportItem {
  id: string;
  reporterId: string | null;
  reporterName: string;
  targetUserId: string;
  targetName: string;
  targetUsername: string | null;
  category: ProfileReportCategory;
  details: string;
  evidenceUrls: string[];
  evidenceSnapshot: Record<string, unknown>;
  status: ProfileReportStatus;
  assignedModeratorId: string | null;
  investigationNotes: string;
  resolutionSummary: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModeratorProfileActionItem {
  id: string;
  reportId: string | null;
  targetUserId: string;
  targetName: string;
  actionType: ProfileModerationActionType;
  redactedFields: ProfileRedactableField[];
  reason: string;
  userNotice: string;
  expiresAt: string | null;
  moderatorId: string | null;
  moderatorName: string;
  createdAt: string;
}

export interface ModeratorProfileAppealItem {
  id: string;
  moderationActionId: string;
  appellantId: string;
  appellantName: string;
  originalModeratorId: string | null;
  originalModeratorName: string;
  appealStatement: string;
  status: ProfileAppealStatus;
  reviewerId: string | null;
  reviewerName: string | null;
  reviewDecisionNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  actionType: ProfileModerationActionType;
  actionRedactedFields: ProfileRedactableField[];
  actionReason: string;
  actionUserNotice: string;
  actionExpiresAt: string | null;
  actionCreatedAt: string;
  actionReportId: string | null;
  reportCategory: ProfileReportCategory | null;
  reportDetails: string | null;
  reportEvidenceUrls: string[];
  reportEvidenceSnapshot: Record<string, unknown> | null;
  canCurrentModeratorReview: boolean;
}

export async function getProfileModerationConsoleData(paging?: {
  reportsPage?: number;
  appealsPage?: number;
  actionsPage?: number;
}): Promise<{
  currentModeratorId: string;
  mfaVerified: boolean;
  reports: ModeratorProfileReportItem[];
  reportsPagination: ProfilePaginationMeta;
  appeals: ModeratorProfileAppealItem[];
  appealsPagination: ProfilePaginationMeta;
  actions: ModeratorProfileActionItem[];
  actionsPagination: ProfilePaginationMeta;
  loadError: string | null;
}> {
  const pageSize = 25;
  const normPage = (raw?: number) =>
    raw && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
  const reportsPage = normPage(paging?.reportsPage);
  const appealsPage = normPage(paging?.appealsPage);
  const actionsPage = normPage(paging?.actionsPage);

  const emptyMeta = (page: number): ProfilePaginationMeta => ({
    page,
    pageSize,
    totalCount: 0,
    totalPages: 1,
  });

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      currentModeratorId: "",
      mfaVerified: false,
      reports: [],
      reportsPagination: emptyMeta(reportsPage),
      appeals: [],
      appealsPagination: emptyMeta(appealsPage),
      actions: [],
      actionsPagination: emptyMeta(actionsPage),
      loadError: "Database connection is not configured.",
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) {
    return {
      currentModeratorId: "",
      mfaVerified: false,
      reports: [],
      reportsPagination: emptyMeta(reportsPage),
      appeals: [],
      appealsPagination: emptyMeta(appealsPage),
      actions: [],
      actionsPagination: emptyMeta(actionsPage),
      loadError: `Unable to verify moderator session: ${userError.message}`,
    };
  }
  const currentModeratorId = user?.id ?? "";

  const [aalRes, reportsRes, appealsRes, actionsRes] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.rpc("list_profile_reports_for_moderation", {
      p_limit: pageSize,
      p_offset: (reportsPage - 1) * pageSize,
    }),
    supabase.rpc("list_profile_appeals_for_moderation", {
      p_limit: pageSize,
      p_offset: (appealsPage - 1) * pageSize,
    }),
    supabase.rpc("list_profile_moderation_actions", {
      p_limit: pageSize,
      p_offset: (actionsPage - 1) * pageSize,
    }),
  ]);

  const queryErrors = [
    aalRes.error && `MFA assurance level (${aalRes.error.message})`,
    reportsRes.error && `profile reports (${reportsRes.error.message})`,
    appealsRes.error && `profile appeals (${appealsRes.error.message})`,
    actionsRes.error && `moderation history (${actionsRes.error.message})`,
  ].filter((msg): msg is string => Boolean(msg));

  const loadError =
    queryErrors.length > 0
      ? `Unable to load some profile moderation queues: ${queryErrors.join("; ")}.`
      : null;

  const rawReports = (reportsRes.data ?? []) as Array<Record<string, unknown>>;
  const rawAppeals = (appealsRes.data ?? []) as Array<Record<string, unknown>>;
  const rawActions = (actionsRes.data ?? []) as Array<Record<string, unknown>>;

  const totalFromRows = (rows: Array<Record<string, unknown>>) => {
    const val = rows[0]?.total_count;
    return typeof val === "number"
      ? val
      : typeof val === "string"
        ? Number.parseInt(val, 10) || rows.length
        : rows.length;
  };
  const reportsTotal = totalFromRows(rawReports);
  const appealsTotal = totalFromRows(rawAppeals);
  const actionsTotal = totalFromRows(rawActions);

  const userIds = new Set<string>();
  for (const r of rawReports) {
    if (typeof r.reporter_id === "string") userIds.add(r.reporter_id);
    if (typeof r.target_user_id === "string") userIds.add(r.target_user_id);
  }
  for (const ap of rawAppeals) {
    if (typeof ap.appellant_id === "string") userIds.add(ap.appellant_id);
    if (typeof ap.original_moderator_id === "string")
      userIds.add(ap.original_moderator_id);
    if (typeof ap.reviewer_id === "string") userIds.add(ap.reviewer_id);
  }
  for (const a of rawActions) {
    if (typeof a.target_user_id === "string") userIds.add(a.target_user_id);
    if (typeof a.moderator_id === "string") userIds.add(a.moderator_id);
  }

  const profileMap = new Map<
    string,
    { displayName: string; username: string | null }
  >();
  if (userIds.size > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name, username")
      .in("id", Array.from(userIds));
    for (const p of profiles ?? []) {
      profileMap.set(p.id as string, {
        displayName:
          (p.display_name as string | null)?.trim() ||
          (p.username as string | null)?.trim() ||
          "Community Member",
        username: (p.username as string | null) ?? null,
      });
    }
  }

  const displayNameFor = (id: unknown, fallback: string) =>
    typeof id === "string" ? (profileMap.get(id)?.displayName ?? fallback) : fallback;

  const reports: ModeratorProfileReportItem[] = rawReports.map((r) => ({
    id: r.id as string,
    reporterId: (r.reporter_id as string | null) ?? null,
    reporterName: displayNameFor(r.reporter_id, "Former Member"),
    targetUserId: r.target_user_id as string,
    targetName: displayNameFor(r.target_user_id, "Contributor"),
    targetUsername: profileMap.get(r.target_user_id as string)?.username ?? null,
    category: r.category as ProfileReportCategory,
    details: r.details as string,
    evidenceUrls: (r.evidence_urls as string[] | null) ?? [],
    evidenceSnapshot: (r.evidence_snapshot as Record<string, unknown>) ?? {},
    status: r.status as ProfileReportStatus,
    assignedModeratorId: (r.assigned_moderator_id as string | null) ?? null,
    investigationNotes: (r.investigation_notes as string) ?? "",
    resolutionSummary: (r.resolution_summary as string | null) ?? null,
    resolvedBy: (r.resolved_by as string | null) ?? null,
    resolvedAt: (r.resolved_at as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }));

  const appeals: ModeratorProfileAppealItem[] = rawAppeals.map((ap) => {
    const originalModeratorId = (ap.original_moderator_id as string | null) ?? null;
    const appellantId = ap.appellant_id as string;
    const status = ap.status as ProfileAppealStatus;
    return {
      id: ap.id as string,
      moderationActionId: ap.moderation_action_id as string,
      appellantId,
      appellantName: displayNameFor(appellantId, "Contributor"),
      originalModeratorId,
      originalModeratorName: displayNameFor(originalModeratorId, "Former Moderator"),
      appealStatement: ap.appeal_statement as string,
      status,
      reviewerId: (ap.reviewer_id as string | null) ?? null,
      reviewerName: ap.reviewer_id
        ? displayNameFor(ap.reviewer_id, "Moderator")
        : null,
      reviewDecisionNotes: (ap.review_decision_notes as string | null) ?? null,
      reviewedAt: (ap.reviewed_at as string | null) ?? null,
      createdAt: ap.created_at as string,
      actionType: ap.action_type as ProfileModerationActionType,
      actionRedactedFields:
        (ap.action_redacted_fields as ProfileRedactableField[] | null) ?? [],
      actionReason: ap.action_reason as string,
      actionUserNotice: ap.action_user_notice as string,
      actionExpiresAt: (ap.action_expires_at as string | null) ?? null,
      actionCreatedAt: ap.action_created_at as string,
      actionReportId: (ap.action_report_id as string | null) ?? null,
      reportCategory: (ap.report_category as ProfileReportCategory | null) ?? null,
      reportDetails: (ap.report_details as string | null) ?? null,
      reportEvidenceUrls: (ap.report_evidence_urls as string[] | null) ?? [],
      reportEvidenceSnapshot:
        (ap.report_evidence_snapshot as Record<string, unknown> | null) ?? null,
      canCurrentModeratorReview:
        status === "pending" &&
        Boolean(currentModeratorId) &&
        originalModeratorId !== currentModeratorId &&
        appellantId !== currentModeratorId,
    };
  });

  const actions: ModeratorProfileActionItem[] = rawActions.map((a) => ({
    id: a.id as string,
    reportId: (a.report_id as string | null) ?? null,
    targetUserId: a.target_user_id as string,
    targetName: displayNameFor(a.target_user_id, "Contributor"),
    actionType: a.action_type as ProfileModerationActionType,
    redactedFields:
      (a.redacted_fields as ProfileRedactableField[] | null) ?? [],
    reason: a.reason as string,
    userNotice: a.user_notice as string,
    expiresAt: (a.expires_at as string | null) ?? null,
    moderatorId: (a.moderator_id as string | null) ?? null,
    moderatorName: displayNameFor(a.moderator_id, "Former Moderator"),
    createdAt: a.created_at as string,
  }));

  return {
    currentModeratorId,
    mfaVerified: aalRes.data?.currentLevel === "aal2",
    reports,
    reportsPagination: {
      page: reportsPage,
      pageSize,
      totalCount: reportsTotal,
      totalPages: Math.max(1, Math.ceil(reportsTotal / pageSize)),
    },
    appeals,
    appealsPagination: {
      page: appealsPage,
      pageSize,
      totalCount: appealsTotal,
      totalPages: Math.max(1, Math.ceil(appealsTotal / pageSize)),
    },
    actions,
    actionsPagination: {
      page: actionsPage,
      pageSize,
      totalCount: actionsTotal,
      totalPages: Math.max(1, Math.ceil(actionsTotal / pageSize)),
    },
    loadError,
  };
}
