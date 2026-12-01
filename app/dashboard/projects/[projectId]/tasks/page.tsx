import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getProjectTaskBoard } from "@/lib/project-tasks";
import { ProjectTaskBoardView } from "./project-task-board";

export const instant = false;

type ProjectTaskPageProps = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{
    error?: string | string[];
    updated?: string | string[];
    comment?: string | string[];
  }>;
};

const updateMessages: Record<string, string> = {
  created: "Task created.",
  saved: "Task updated.",
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProjectTaskPage({ params, searchParams }: ProjectTaskPageProps) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(projectId).success) notFound();

  await requireVerifiedUser();
  const board = await getProjectTaskBoard(projectId);
  if (!board) notFound();
  const errorMessage = first(query.error);
  const updateMessage = updateMessages[first(query.updated) ?? ""];
  const commentPosted = first(query.comment) === "posted";

  return (
    <PageShell
      title={`${board.project.title} workspace`}
      description="Coordinate project work, track task status, and share updates with your team."
    >
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/dashboard/projects">
          My projects
        </Link>
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href={`/projects/${board.project.slug}`}>
          Public project details
        </Link>
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/discussions`}>
          Project discussions
        </Link>
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href={`/dashboard/projects/${projectId}/documentation`}>
          Project documentation
        </Link>
      </div>

      {errorMessage && (
        <p aria-live="polite" className="mt-6 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {errorMessage}
        </p>
      )}
      {updateMessage && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          {updateMessage}
        </p>
      )}
      {commentPosted && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          Comment posted.
        </p>
      )}

      {!board.hasAccess ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12">
          <h2 className="text-lg font-semibold">Project workspace access is limited</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Task boards are available to active project members and authorized project managers. You can still read the public project information.
          </p>
          <Link className="mt-5 inline-flex min-h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364] hover:text-[#56d364]" href={`/projects/${board.project.slug}`}>
            View public project
          </Link>
        </section>
      ) : (
        <>
          {board.project.status === "archived" && (
            <p className="mt-6 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
              This project is archived. Tasks and comments are available as read-only history.
            </p>
          )}
          {board.totalTasks > board.tasks.length && (
            <p className="mt-6 rounded-md border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100" role="status">
              Showing up to 1,000 tasks. Contact a project manager if you need help finding another task.
            </p>
          )}
          <ProjectTaskBoardView
            canManage={board.canManage && board.project.status !== "archived"}
            comments={board.comments}
            history={board.history}
            isArchived={board.project.status === "archived"}
            memberNames={board.memberNames}
            members={board.members}
            projectId={projectId}
            tasks={board.tasks}
            viewerId={board.viewerId}
          />
        </>
      )}
    </PageShell>
  );
}
