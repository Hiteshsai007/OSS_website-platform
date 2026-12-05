import { z } from "zod";
import {
  fetchPublicGitHubPullRequests,
  fetchPublicGitHubRepoSnapshot,
  parseGitHubRepositoryUrl,
} from "@/lib/github/public-issues";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  runPublicSupabaseQuery,
  throwSupabaseQueryError,
  type PublicSetupIssue,
} from "@/lib/supabase/public-fallback";
import {
  projectGithubWorkItemSchema,
  projectRowSchema,
  projectStatuses,
  type Project,
  type ProjectGithubWorkItem,
  type ProjectGithubWorkItemType,
  type ProjectStatus,
} from "@/lib/project-schema";
import { publicMembershipBadges } from "@/lib/verification-badges";

export {
  getProjectPullRequestStatus,
  projectGithubWorkItemSchema,
  projectRowSchema,
  projectStatuses,
  projectStatusLabel,
  type Project,
  type ProjectGithubWorkItem,
  type ProjectGithubWorkItemType,
  type ProjectPullRequestStatus,
  type ProjectStatus,
} from "@/lib/project-schema";

function isProjectStatus(value: string | undefined): value is ProjectStatus {
  return value !== undefined && projectStatuses.some((status) => status === value);
}

const projectFacetSchema = z.object({
  category: z.string(),
  technologies: z.array(z.string()),
});

const projectMembershipSchema = z.object({
  role: z.enum(["lead", "maintainer", "contributor"]),
  status: z.enum(["invited", "active", "left"]),
  joined_at: z.string(),
  project: projectRowSchema,
});

const publicProjectMaintainerSchema = z.object({
  display_name: z.string().trim().min(1),
  role: z.enum(["lead", "maintainer"]),
});

const publicProjectContributorSchema = z.object({
  user_id: z.string().uuid(),
  display_name: z.string().trim().min(1),
  username: z.string().nullable(),
  role: z.enum(["lead", "maintainer", "contributor"]),
  github_verified: z.boolean(),
  github_username: z.string().nullable(),
  membership_badge: z.enum(publicMembershipBadges),
});

export type ProjectMembership = z.infer<typeof projectMembershipSchema>;
export type PublicProjectMaintainer = z.infer<typeof publicProjectMaintainerSchema>;
export type PublicProjectContributor = z.infer<typeof publicProjectContributorSchema>;

export const projectColumns = [
  "id",
  "slug",
  "title",
  "summary",
  "description",
  "category",
  "technologies",
  "status",
  "visibility",
  "source",
  "github_repository_id",
  "repository_url",
  "cover_image_url",
  "docs_url",
  "github_stars",
  "github_forks",
  "github_open_issues",
  "github_open_pull_requests",
  "github_contributors",
  "last_activity_at",
  "github_synced_at",
  "featured",
  "display_order",
  "updated_at",
].join(",");

export type ProjectActivityResult = {
  items: ProjectGithubWorkItem[];
  error: string | null;
  rateLimited: boolean;
  source: "database" | "github_api" | "none";
};

export type ProjectStatusFilter = ProjectStatus | "all" | "current";

export type ProjectFilters = {
  query: string;
  category: string;
  technology: string;
  status: ProjectStatusFilter;
  page: number;
};

export const projectPageSize = 24;

export function parseProjectFilters(
  params: Record<string, string | string[] | undefined>,
): ProjectFilters {
  const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;
  const statusValue = first(params.status);
  const status: ProjectStatusFilter =
    statusValue === "all" || statusValue === "current" || isProjectStatus(statusValue)
      ? statusValue
      : "current";
  const pageValue = Number.parseInt(first(params.page) ?? "1", 10);

  return {
    query: (first(params.q) ?? "").trim().slice(0, 100),
    category: (first(params.category) ?? "").trim().slice(0, 80),
    technology: (first(params.technology) ?? "").trim().slice(0, 80),
    status,
    page: Number.isSafeInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 1000) : 1,
  };
}

export function projectCategoryLabel(category: string): string {
  return category.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export async function listMyProjectMemberships(): Promise<ProjectMembership[]> {
  const supabase = await getSupabaseClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  throwQueryError("identify the signed-in user for project memberships", userError);
  if (!userData.user) {
    throw new Error("Project memberships require an authenticated user.");
  }

  const { data, error } = await supabase
    .from("project_members")
    .select(`role, status, joined_at, project:projects!inner(${projectColumns})`)
    .eq("user_id", userData.user.id)
    .eq("status", "active")
    .order("joined_at", { ascending: false });

  throwQueryError("load project memberships", error);
  return z.array(projectMembershipSchema).parse(data ?? []);
}

export function projectPageHref(filters: ProjectFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.category) params.set("category", filters.category);
  if (filters.technology) params.set("technology", filters.technology);
  if (filters.status !== "current") params.set("status", filters.status);
  params.set("page", String(page));
  return `/projects?${params.toString()}`;
}

async function getSupabaseClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error("Project discovery requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}

function throwQueryError(operation: string, error: { code?: string; message: string } | null): void {
  throwSupabaseQueryError(operation, error);
}

export async function listProjects(
  filters: ProjectFilters,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
) {
  return runPublicSupabaseQuery({
    fallback: {
      projects: [],
      categories: [],
      technologies: [],
      totalCount: 0,
      totalPages: 1,
      page: filters.page,
    },
    operation: "Project discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const offset = (filters.page - 1) * projectPageSize;
      let projectQuery = supabase
        .from("projects")
        .select(projectColumns, { count: "exact" })
        .order("featured", { ascending: false })
        .order("display_order", { ascending: true })
        .order("title", { ascending: true })
        .range(offset, offset + projectPageSize - 1);

      if (filters.query) {
        projectQuery = projectQuery.textSearch("search_document", filters.query, {
          config: "simple",
          type: "websearch",
        });
      }
      if (filters.category) {
        projectQuery = projectQuery.eq("category", filters.category);
      }
      if (filters.technology) {
        projectQuery = projectQuery.contains("technologies", [filters.technology]);
      }
      if (filters.status === "current") {
        projectQuery = projectQuery.neq("status", "archived");
      } else if (filters.status !== "all") {
        projectQuery = projectQuery.eq("status", filters.status);
      }

      const [projectResult, facetResult] = await Promise.all([
        projectQuery,
        supabase.from("projects").select("category, technologies").limit(500),
      ]);
      throwQueryError("load projects", projectResult.error);
      throwQueryError("load project filters", facetResult.error);

      const projects = z.array(projectRowSchema).parse(projectResult.data ?? []);
      const facetRows = z.array(projectFacetSchema).parse(facetResult.data ?? []);
      const categories = [...new Set(facetRows.map((row) => row.category))].sort();
      const technologies = [...new Set(facetRows.flatMap((row) => row.technologies))].sort();
      const totalCount = projectResult.count ?? projects.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / projectPageSize));

      return {
        projects,
        categories,
        technologies,
        totalCount,
        totalPages,
        page: filters.page,
      };
    },
  });
}

export async function listActiveOfficialProjects(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}): Promise<Project[]> {
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Project discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("projects")
        .select(projectColumns)
        .eq("source", "github_org")
        .eq("visibility", "public")
        .eq("status", "active")
        .not("repository_url", "is", null)
        .order("featured", { ascending: false })
        .order("display_order", { ascending: true })
        .order("title", { ascending: true });

      throwQueryError("load active official repositories", error);
      return z.array(projectRowSchema).parse(data ?? []);
    },
  });
}

export async function listActivePublicGithubProjects(options?: {
  onSetupIssue?: (issue: PublicSetupIssue) => void;
}) {
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Project discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("projects")
        .select(projectColumns)
        .eq("visibility", "public")
        .eq("status", "active")
        .not("repository_url", "is", null)
        .order("featured", { ascending: false })
        .order("display_order", { ascending: true })
        .order("title", { ascending: true });

      throwQueryError("load active public repositories", error);
      return z.array(projectRowSchema).parse(data ?? []);
    },
  });
}

export async function listFeaturedProjects(
  limit = 6,
  options?: { onSetupIssue?: (issue: PublicSetupIssue) => void },
) {
  return runPublicSupabaseQuery({
    fallback: [],
    operation: "Project discovery",
    onSetupIssue: options?.onSetupIssue,
    run: async (supabase) => {
      const { data, error } = await supabase
        .from("projects")
        .select(projectColumns)
        .eq("visibility", "public")
        .neq("status", "archived")
        .order("featured", { ascending: false })
        .order("display_order", { ascending: true })
        .order("title", { ascending: true })
        .limit(limit);

      throwQueryError("load featured projects", error);
      return z.array(projectRowSchema).parse(data ?? []);
    },
  });
}

export async function getProjectBySlug(slug: string): Promise<Project | null> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("projects")
    .select(projectColumns)
    .eq("slug", slug)
    .maybeSingle();

  throwQueryError("load project details", error);
  return data ? projectRowSchema.parse(data) : null;
}

export async function listPublicProjectMaintainers(projectId: string): Promise<PublicProjectMaintainer[]> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.rpc("list_public_project_maintainers", {
    target_project_id: projectId,
  });

  throwQueryError("load public project maintainers", error);
  return z.array(publicProjectMaintainerSchema).parse(data ?? []);
}

export async function listPublicProjectContributors(
  projectId: string,
): Promise<PublicProjectContributor[]> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.rpc("list_public_project_contributors", {
    target_project_id: projectId,
  });

  if (error) {
    throwQueryError("load public project contributors", error);
  }
  return z.array(publicProjectContributorSchema).parse(data ?? []);
}

const githubWorkItemColumns = [
  "github_item_id",
  "item_number",
  "item_type",
  "title",
  "html_url",
  "state",
  "author_login",
  "labels",
  "is_draft",
  "is_merged",
  "merged_at",
  "created_at",
  "updated_at",
].join(",");

export async function listProjectGithubActivity(
  project: Project,
  itemType: ProjectGithubWorkItemType,
  options?: {
    fallbackRepoFullName?: string | null;
    githubRepositoryId?: number | null;
    repositoryUrl?: string | null;
    githubLastSyncedAt?: string | null;
    limit?: number;
  },
): Promise<ProjectActivityResult> {
  const issueLimit = options?.limit ?? 12;
  const prPerStateLimit = options?.limit ?? 50;
  const targetGithubRepositoryId =
    options?.githubRepositoryId !== undefined
      ? options.githubRepositoryId
      : project.github_repository_id;
  const targetRepositoryUrl =
    options?.repositoryUrl !== undefined ? options.repositoryUrl : project.repository_url;
  const targetGithubLastSyncedAt =
    options?.githubLastSyncedAt !== undefined
      ? options.githubLastSyncedAt
      : project.github_synced_at;
  let dbQuerySucceeded = false;
  let dbErrorMessage: string | null = null;

  if (targetGithubRepositoryId !== null) {
    try {
      const supabase = await getSupabaseClient();
      if (itemType === "issue") {
        const { data, error } = await supabase
          .from("github_work_items")
          .select(githubWorkItemColumns)
          .eq("github_repository_id", targetGithubRepositoryId)
          .eq("item_type", "issue")
          .eq("state", "open")
          .eq("is_deleted", false)
          .order("updated_at", { ascending: false })
          .limit(issueLimit);

        if (!error) {
          dbQuerySucceeded = true;
          if (data && data.length > 0) {
            return {
              items: z.array(projectGithubWorkItemSchema).parse(data),
              error: null,
              rateLimited: false,
              source: "database",
            };
          }
        } else {
          dbErrorMessage = "Could not load synced issues from the database.";
        }
      } else {
        // Fetch open and closed/merged PRs separately so recently updated closed/merged PRs
        // cannot push older open PRs out of the result window.
        const [openResult, closedResult] = await Promise.all([
          supabase
            .from("github_work_items")
            .select(githubWorkItemColumns)
            .eq("github_repository_id", targetGithubRepositoryId)
            .eq("item_type", "pull_request")
            .eq("state", "open")
            .eq("is_deleted", false)
            .order("updated_at", { ascending: false })
            .limit(prPerStateLimit),
          supabase
            .from("github_work_items")
            .select(githubWorkItemColumns)
            .eq("github_repository_id", targetGithubRepositoryId)
            .eq("item_type", "pull_request")
            .eq("state", "closed")
            .eq("is_deleted", false)
            .order("updated_at", { ascending: false })
            .limit(prPerStateLimit),
        ]);

        if (!openResult.error && !closedResult.error) {
          dbQuerySucceeded = true;
          const combined = [
            ...z.array(projectGithubWorkItemSchema).parse(openResult.data ?? []),
            ...z.array(projectGithubWorkItemSchema).parse(closedResult.data ?? []),
          ].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

          if (combined.length > 0) {
            return {
              items: combined,
              error: null,
              rateLimited: false,
              source: "database",
            };
          }
        } else {
          dbErrorMessage = "Could not load synced pull requests from the database.";
        }
      }
    } catch {
      dbErrorMessage =
        itemType === "pull_request"
          ? "Could not load synced pull requests right now."
          : "Could not load synced issues right now.";
    }
  }

  const parsedRepo = parseGitHubRepositoryUrl(targetRepositoryUrl);
  const repoFullName = parsedRepo?.fullName ?? options?.fallbackRepoFullName ?? null;

  // Never query unauthenticated public GitHub endpoints for non-public projects.
  if (!repoFullName || project.visibility !== "public") {
    return {
      items: [],
      error: dbErrorMessage,
      rateLimited: false,
      source: targetGithubRepositoryId !== null ? "database" : "none",
    };
  }

  if (itemType === "issue") {
    const snapshot = await fetchPublicGitHubRepoSnapshot(repoFullName);
    if (!snapshot.ok) {
      if (dbQuerySucceeded && targetGithubLastSyncedAt !== null && !snapshot.rateLimited) {
        return {
          items: [],
          error: null,
          rateLimited: false,
          source: "database",
        };
      }
      return {
        items: [],
        error: snapshot.rateLimited
          ? "GitHub API rate limit reached while loading issues. Please try again shortly or view them directly on GitHub."
          : "Could not load issues from GitHub right now.",
        rateLimited: snapshot.rateLimited,
        source: "github_api",
      };
    }

    return {
      items: snapshot.issues
        .filter((issue) => issue.state === "open")
        .slice(0, issueLimit)
        .map((issue) => ({
          github_item_id: issue.id,
          item_number: issue.number,
          item_type: "issue" as const,
          title: issue.title,
          html_url: issue.html_url,
          state: issue.state,
          author_login: issue.user?.login ?? null,
          labels: (issue.labels ?? []).map((lbl) => lbl.name),
          is_draft: false,
          is_merged: false,
          merged_at: null,
          created_at: issue.created_at,
          updated_at: issue.updated_at,
        })),
      error: null,
      rateLimited: false,
      source: "github_api",
    };
  }

  const prSnapshot = await fetchPublicGitHubPullRequests(repoFullName);
  if (!prSnapshot.ok) {
    if (dbQuerySucceeded && targetGithubLastSyncedAt !== null && !prSnapshot.rateLimited) {
      return {
        items: [],
        error: null,
        rateLimited: false,
        source: "database",
      };
    }
    return {
      items: [],
      error: prSnapshot.rateLimited
        ? "GitHub API rate limit reached while loading pull requests. Please try again shortly or view them directly on GitHub."
        : "Could not load pull requests from GitHub right now.",
      rateLimited: prSnapshot.rateLimited,
      source: "github_api",
    };
  }

  // Keep open PRs and closed/merged PRs balanced so recently updated closed/merged PRs
  // do not hide older open pull requests.
  const openPulls = prSnapshot.pullRequests
    .filter((pr) => pr.state === "open")
    .slice(0, prPerStateLimit);
  const closedPulls = prSnapshot.pullRequests
    .filter((pr) => pr.state !== "open")
    .slice(0, prPerStateLimit);
  const balancedPulls = [...openPulls, ...closedPulls].sort(
    (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at),
  );

  return {
    items: balancedPulls.map((pr) => ({
      github_item_id: pr.id,
      item_number: pr.number,
      item_type: "pull_request" as const,
      title: pr.title,
      html_url: pr.html_url,
      state: pr.state,
      author_login: pr.user?.login ?? null,
      labels: (pr.labels ?? []).map((lbl) => lbl.name),
      is_draft: Boolean(pr.draft),
      is_merged: Boolean(pr.merged_at),
      merged_at: pr.merged_at ?? null,
      created_at: pr.created_at,
      updated_at: pr.updated_at,
    })),
    error: null,
    rateLimited: false,
    source: "github_api",
  };
}

export async function listProjectGithubWorkItems(
  project: Project,
  itemType: ProjectGithubWorkItemType,
): Promise<ProjectGithubWorkItem[]> {
  const result = await listProjectGithubActivity(project, itemType);
  return result.items;
}

export async function getProjectById(id: string): Promise<Project | null> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from("projects")
    .select(projectColumns)
    .eq("id", id)
    .maybeSingle();

  throwQueryError("load managed project", error);
  return data ? projectRowSchema.parse(data) : null;
}
