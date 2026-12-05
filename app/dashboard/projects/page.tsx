import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { MyParticipationRequests } from "@/components/projects/my-participation-requests";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import {
  listMyProjectParticipationRequests,
  listMyReviewableParticipationProjects,
} from "@/lib/project-participation";
import {
  listMyProjectMemberships,
  projectCategoryLabel,
  projectStatusLabel,
} from "@/lib/projects";

export const instant = false;

export default async function DashboardProjectsPage() {
  const supabase = await requireVerifiedUser();
  const [memberships, participationRequests, reviewableProjects] =
    await Promise.all([
      listMyProjectMemberships(),
      listMyProjectParticipationRequests(supabase),
      listMyReviewableParticipationProjects(supabase),
    ]);

  return (
    <PageShell
      title="My projects"
      description="Projects you actively contribute to, with your team role and the latest project status."
    >
      {memberships.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12">
          <h2 className="text-lg font-semibold">No active project memberships</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            When a project lead adds you to a team, its workspace will appear here. You can explore current projects or track a proposal you have submitted.
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
            <Link className="text-[#2da44e] hover:underline" href="/projects">Explore projects</Link>
            <Link className="text-[#2da44e] hover:underline" href="/dashboard/projects/proposals">View my proposals</Link>
          </div>
        </section>
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {memberships.map(({ project, role, joined_at }) => (
            <li
              className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
              key={project.id}
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                {projectCategoryLabel(project.category)} · {projectStatusLabel(project.status)}
              </p>
              <h2 className="mt-2 text-xl font-semibold">{project.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-[var(--muted)]">{project.summary}</p>
              <p className="mt-4 text-sm">
                <span className="font-medium">Team role:</span>{" "}
                {role.replace(/\b\w/g, (letter) => letter.toUpperCase())}
                <span aria-hidden="true"> · </span>
                <span className="font-medium">Joined:</span>{" "}
                <time dateTime={joined_at}>
                  {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(joined_at))}
                </time>
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {project.technologies.slice(0, 4).map((technology) => (
                  <span
                    className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--muted)]"
                    key={technology}
                  >
                    {technology}
                  </span>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  className="inline-flex min-h-11 items-center rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white hover:bg-[#238636]"
                  href={`/dashboard/projects/${project.id}/tasks`}
                >
                  Open workspace
                  <span className="sr-only">: {project.title}</span>
                </Link>
                <Link
                  className="inline-flex min-h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364] hover:text-[#56d364]"
                  href={`/projects/${project.slug}`}
                >
                  Public details
                  <span className="sr-only">: {project.title}</span>
                </Link>
                <Link
                  className="inline-flex min-h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364] hover:text-[#56d364]"
                  href={`/dashboard/projects/${project.id}/discussions`}
                >
                  Discussions
                  <span className="sr-only">: {project.title}</span>
                </Link>
                <Link
                  className="inline-flex min-h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364] hover:text-[#56d364]"
                  href={`/dashboard/projects/${project.id}/documentation`}
                >
                  Documentation
                  <span className="sr-only">: {project.title}</span>
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-10">
        <MyParticipationRequests
          requests={participationRequests}
          reviewableProjects={reviewableProjects}
        />
      </div>
    </PageShell>
  );
}
