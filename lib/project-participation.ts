import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  PROJECT_PARTICIPATION_ROLES,
  PROJECT_PARTICIPATION_STATUSES,
  type ProjectParticipationRole,
  type ProjectParticipationStatus,
} from "@/lib/validation/project-participation";

const statusSchema = z.enum(PROJECT_PARTICIPATION_STATUSES);
const roleSchema = z.enum(PROJECT_PARTICIPATION_ROLES);

export interface ParticipationHistoryEntry {
  id: string;
  requestId: string;
  fromStatus: ProjectParticipationStatus | null;
  toStatus: ProjectParticipationStatus;
  note: string | null;
  changedAt: string;
}

export interface MyParticipationRequestItem {
  id: string;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  projectStatus: string;
  status: ProjectParticipationStatus;
  desiredRole: ProjectParticipationRole;
  assignedRole: ProjectParticipationRole | null;
  motivation: string;
  skills: string[];
  availability: string;
  portfolioUrl: string | null;
  reviewerDisplayName: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  withdrawnAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  history: ParticipationHistoryEntry[];
}

export interface ReviewableParticipationProject {
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  projectStatus: string;
  pendingCount: number;
}

export interface ReviewQueueRequestItem {
  id: string;
  projectId: string;
  userId: string;
  applicantDisplayName: string;
  applicantGithubUsername: string | null;
  status: ProjectParticipationStatus;
  desiredRole: ProjectParticipationRole;
  assignedRole: ProjectParticipationRole | null;
  motivation: string;
  skills: string[];
  availability: string;
  portfolioUrl: string | null;
  reviewerId: string | null;
  reviewerDisplayName: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  withdrawnAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  history: ParticipationHistoryEntry[];
}

export interface ProjectParticipationViewerState {
  authenticated: boolean;
  emailVerified: boolean;
  activeMembershipRole: "lead" | "maintainer" | "contributor" | null;
  canReviewRequests: boolean;
  activeRequest: {
    id: string;
    status: ProjectParticipationStatus;
    desiredRole: ProjectParticipationRole;
    version: number;
    createdAt: string;
  } | null;
}

const myRequestRowSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  project_slug: z.string(),
  project_title: z.string(),
  project_status: z.string(),
  status: statusSchema,
  desired_role: roleSchema,
  assigned_role: roleSchema.nullable(),
  motivation: z.string(),
  skills: z.array(z.string()).default([]),
  availability: z.string(),
  portfolio_url: z.string().nullable(),
  reviewer_display_name: z.string().nullable(),
  review_notes: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  withdrawn_at: z.string().nullable(),
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});

const reviewableProjectRowSchema = z.object({
  project_id: z.string().uuid(),
  project_slug: z.string(),
  project_title: z.string(),
  project_status: z.string(),
  pending_count: z.coerce.number().int().min(0),
});

const reviewQueueRowSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  user_id: z.string().uuid(),
  applicant_display_name: z.string(),
  applicant_github_username: z.string().nullable(),
  status: statusSchema,
  desired_role: roleSchema,
  assigned_role: roleSchema.nullable(),
  motivation: z.string(),
  skills: z.array(z.string()).default([]),
  availability: z.string(),
  portfolio_url: z.string().nullable(),
  reviewer_id: z.string().uuid().nullable(),
  reviewer_display_name: z.string().nullable(),
  review_notes: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  withdrawn_at: z.string().nullable(),
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  total_count: z.coerce.number().int().min(0),
});

const historyRowSchema = z.object({
  id: z.string().uuid(),
  request_id: z.string().uuid(),
  from_status: statusSchema.nullable(),
  to_status: statusSchema,
  note: z.string().nullable(),
  changed_at: z.string(),
});

async function loadHistoryMap(
  supabase: SupabaseClient,
  requestIds: string[],
): Promise<Map<string, ParticipationHistoryEntry[]>> {
  const map = new Map<string, ParticipationHistoryEntry[]>();
  if (requestIds.length === 0) return map;

  const { data, error } = await supabase
    .from("project_participation_request_history")
    .select("id, request_id, from_status, to_status, note, changed_at")
    .in("request_id", requestIds)
    .order("changed_at", { ascending: false });

  if (error || !data) return map;

  const parsed = z.array(historyRowSchema).safeParse(data);
  if (!parsed.success) return map;

  for (const row of parsed.data) {
    const entry: ParticipationHistoryEntry = {
      id: row.id,
      requestId: row.request_id,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      note: row.note,
      changedAt: row.changed_at,
    };
    const existing = map.get(row.request_id) ?? [];
    existing.push(entry);
    map.set(row.request_id, existing);
  }
  return map;
}

export async function getProjectParticipationViewerState(
  projectId: string,
  providedClient?: SupabaseClient | null,
): Promise<ProjectParticipationViewerState> {
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) {
    return {
      authenticated: false,
      emailVerified: false,
      activeMembershipRole: null,
      canReviewRequests: false,
      activeRequest: null,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      authenticated: false,
      emailVerified: false,
      activeMembershipRole: null,
      canReviewRequests: false,
      activeRequest: null,
    };
  }

  const [memberRes, activeReqRes, reviewRoleRes] = await Promise.all([
    supabase
      .from("project_members")
      .select("role, status")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("project_participation_requests")
      .select("id, status, desired_role, version, created_at")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .in("status", ["submitted", "under_review"])
      .maybeSingle(),
    supabase.rpc("has_project_participation_review_role", {
      p_project_id: projectId,
    }),
  ]);

  const roleValue = memberRes.data?.role;
  const activeMembershipRole =
    roleValue === "lead" ||
    roleValue === "maintainer" ||
    roleValue === "contributor"
      ? roleValue
      : null;

  const reqRow = activeReqRes.data;
  const activeRequest =
    reqRow &&
    statusSchema.safeParse(reqRow.status).success &&
    roleSchema.safeParse(reqRow.desired_role).success
      ? {
          id: String(reqRow.id),
          status: reqRow.status as ProjectParticipationStatus,
          desiredRole: reqRow.desired_role as ProjectParticipationRole,
          version: Number(reqRow.version),
          createdAt: String(reqRow.created_at),
        }
      : null;

  return {
    authenticated: true,
    emailVerified: Boolean(user.email_confirmed_at),
    activeMembershipRole,
    canReviewRequests: Boolean(reviewRoleRes.data),
    activeRequest,
  };
}

export async function listMyProjectParticipationRequests(
  providedClient?: SupabaseClient | null,
): Promise<MyParticipationRequestItem[]> {
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) return [];

  const { data, error } = await supabase.rpc(
    "list_my_project_participation_requests",
  );
  if (error || !Array.isArray(data)) return [];

  const parsed = z.array(myRequestRowSchema).safeParse(data);
  if (!parsed.success) return [];

  const historyMap = await loadHistoryMap(
    supabase,
    parsed.data.map((r) => r.id),
  );

  return parsed.data.map((row) => ({
    id: row.id,
    projectId: row.project_id,
    projectSlug: row.project_slug,
    projectTitle: row.project_title,
    projectStatus: row.project_status,
    status: row.status,
    desiredRole: row.desired_role,
    assignedRole: row.assigned_role,
    motivation: row.motivation,
    skills: row.skills,
    availability: row.availability,
    portfolioUrl: row.portfolio_url,
    reviewerDisplayName: row.reviewer_display_name,
    reviewNotes: row.review_notes,
    reviewedAt: row.reviewed_at,
    withdrawnAt: row.withdrawn_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    history: historyMap.get(row.id) ?? [],
  }));
}

export async function listMyReviewableParticipationProjects(
  providedClient?: SupabaseClient | null,
): Promise<ReviewableParticipationProject[]> {
  const supabase = providedClient ?? (await createSupabaseServerClient());
  if (!supabase) return [];

  const { data, error } = await supabase.rpc(
    "list_my_reviewable_participation_projects",
  );
  if (error || !Array.isArray(data)) return [];

  const parsed = z.array(reviewableProjectRowSchema).safeParse(data);
  if (!parsed.success) return [];

  return parsed.data.map((row) => ({
    projectId: row.project_id,
    projectSlug: row.project_slug,
    projectTitle: row.project_title,
    projectStatus: row.project_status,
    pendingCount: row.pending_count,
  }));
}

export async function getProjectParticipationReviewQueue({
  projectId,
  status = null,
  page = 1,
  pageSize = 20,
  supabase,
}: {
  projectId: string;
  status?: ProjectParticipationStatus | null;
  page?: number;
  pageSize?: number;
  supabase: SupabaseClient;
}): Promise<{
  requests: ReviewQueueRequestItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  loadError?: string;
}> {
  const safePage = Math.max(1, page);
  const safePageSize = Math.min(50, Math.max(1, pageSize));
  const offset = (safePage - 1) * safePageSize;

  const { data, error } = await supabase.rpc(
    "list_project_participation_requests_for_review",
    {
      p_project_id: projectId,
      p_status: status,
      p_limit: safePageSize,
      p_offset: offset,
    },
  );

  if (error) {
    return {
      requests: [],
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        totalCount: 0,
        totalPages: 1,
      },
      loadError: error.message,
    };
  }

  const parsed = z.array(reviewQueueRowSchema).safeParse(data ?? []);
  if (!parsed.success) {
    return {
      requests: [],
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        totalCount: 0,
        totalPages: 1,
      },
      loadError: "Unable to parse participation requests.",
    };
  }

  const rows = parsed.data;
  let totalCount = rows[0]?.total_count ?? 0;

  // When a decision empties a page beyond page 1, the windowed RPC returns 0 rows.
  // Fetch the exact filtered count via RLS so pagination and redirects stay accurate.
  if (rows.length === 0 && safePage > 1) {
    let countQuery = supabase
      .from("project_participation_requests")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId);
    if (status) {
      countQuery = countQuery.eq("status", status);
    }
    const { count } = await countQuery;
    if (typeof count === "number") {
      totalCount = count;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
  const historyMap = await loadHistoryMap(
    supabase,
    rows.map((r) => r.id),
  );

  return {
    requests: rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      userId: row.user_id,
      applicantDisplayName: row.applicant_display_name,
      applicantGithubUsername: row.applicant_github_username,
      status: row.status,
      desiredRole: row.desired_role,
      assignedRole: row.assigned_role,
      motivation: row.motivation,
      skills: row.skills,
      availability: row.availability,
      portfolioUrl: row.portfolio_url,
      reviewerId: row.reviewer_id,
      reviewerDisplayName: row.reviewer_display_name,
      reviewNotes: row.review_notes,
      reviewedAt: row.reviewed_at,
      withdrawnAt: row.withdrawn_at,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      history: historyMap.get(row.id) ?? [],
    })),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalCount,
      totalPages,
    },
  };
}
