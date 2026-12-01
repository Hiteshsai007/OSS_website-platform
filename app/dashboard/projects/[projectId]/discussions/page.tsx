import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getProjectDiscussionData } from "@/lib/project-discussions";

export const instant = false;

type ProjectDiscussionsIndexProps = {
  params: Promise<{ projectId: string }>;
};

export default async function ProjectDiscussionsIndex({ params }: ProjectDiscussionsIndexProps) {
  const { projectId } = await params;
  if (!z.string().uuid().safeParse(projectId).success) notFound();

  await requireVerifiedUser();
  const data = await getProjectDiscussionData(projectId);
  if (!data) notFound();
  if (!data.hasAccess) {
    return (
      <PageShell title={`${data.project.title} discussions`} description="Project team discussion channels.">
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12">
          <h2 className="text-lg font-semibold">Project discussion access is limited</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Discussions are available to active project members and authorized project managers.
          </p>
          <Link className="mt-5 inline-flex min-h-11 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:border-[#56d364] hover:text-[#56d364]" href={`/projects/${data.project.slug}`}>
            View public project
          </Link>
        </section>
      </PageShell>
    );
  }

  const defaultChannel = data.channels.find((channel) => channel.is_default) ?? data.channels[0];
  if (defaultChannel) {
    redirect(`/dashboard/projects/${projectId}/discussions/${defaultChannel.slug}`);
  }

  return (
    <PageShell title={`${data.project.title} discussions`} description="Project team discussion channels.">
      <p className="mt-8 rounded-md border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100">
        This project does not have a discussion channel yet. Ask a project lead to create one.
      </p>
    </PageShell>
  );
}
