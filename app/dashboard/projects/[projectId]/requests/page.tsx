import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireProjectParticipationReviewer } from "@/lib/auth/require-project-participation-reviewer";
import { getProjectParticipationReviewQueue } from "@/lib/project-participation";
import {
  PROJECT_PARTICIPATION_STATUSES,
  type ProjectParticipationStatus,
} from "@/lib/validation/project-participation";
import { ParticipationReviewClient } from "./participation-review-client";

const uuidSchema = z.string().uuid();
const statusParamSchema = z.enum(PROJECT_PARTICIPATION_STATUSES);

export const instant = false;

export const metadata = {
  title: "Project Participation Requests | OSS Club",
};

export default async function ProjectParticipationRequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const { projectId } = await params;
  if (!uuidSchema.safeParse(projectId).success) {
    notFound();
  }

  const { supabase, canAssignMaintainer } =
    await requireProjectParticipationReviewer(projectId);

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, slug, title, status, visibility")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !project) {
    notFound();
  }

  const resolvedSearch = await searchParams;
  const parsedStatus = resolvedSearch.status
    ? statusParamSchema.safeParse(resolvedSearch.status)
    : null;
  const activeStatus: ProjectParticipationStatus | null =
    parsedStatus && parsedStatus.success ? parsedStatus.data : null;

  const parsedPage = Number.parseInt(resolvedSearch.page ?? "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const queue = await getProjectParticipationReviewQueue({
    projectId,
    status: activeStatus,
    page,
    pageSize: 20,
    supabase,
  });

  if (!queue.loadError && page > queue.pagination.totalPages) {
    const params = new URLSearchParams();
    if (activeStatus) params.set("status", activeStatus);
    if (queue.pagination.totalPages > 1) {
      params.set("page", String(queue.pagination.totalPages));
    }
    const qs = params.toString();
    redirect(
      qs
        ? `/dashboard/projects/${projectId}/requests?${qs}`
        : `/dashboard/projects/${projectId}/requests`,
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted">
            Participation review queue
          </p>
          <h1 className="mt-1 text-2xl font-bold text-foreground">
            {project.title}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Review contributor participation requests. Approving a request
            immediately grants active project membership and workspace access.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition hover:border-accent"
            href={`/projects/${project.slug}`}
          >
            View project
          </Link>
          <Link
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground transition hover:border-accent"
            href="/dashboard/projects"
          >
            Back to projects
          </Link>
        </div>
      </div>

      <ParticipationReviewClient
        activeStatus={activeStatus}
        canAssignMaintainer={canAssignMaintainer}
        loadError={queue.loadError}
        pagination={queue.pagination}
        projectId={project.id}
        projectSlug={project.slug}
        projectTitle={project.title}
        requests={queue.requests}
      />
    </div>
  );
}
