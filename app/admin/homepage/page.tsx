import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HomepageEditor } from "@/app/admin/homepage/homepage-editor";
import { getPermissionDecisions } from "@/lib/auth/permissions";
import { requireHomepageManager } from "@/lib/auth/require-homepage-manager";
import { listPublishedEvents } from "@/lib/events";
import {
  homepageContentSchema,
  parsedDefaultHomepageContent,
} from "@/lib/homepage-content-schema";

export const instant = false;

const versionSchema = z.object({
  id: z.string().uuid(),
  revision: z.number().int().positive(),
  status: z.enum(["draft", "scheduled", "published"]),
  scheduled_at: z.string().datetime({ offset: true }).nullable(),
  published_at: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
});

const versionListSchema = z.array(versionSchema);
const uuidSchema = z.string().uuid();

function formatVersionDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

export default async function AdminHomepagePage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; saved?: string }>;
}) {
  const params = await searchParams;
  const supabase = await requireHomepageManager();
  const permissions = await getPermissionDecisions(supabase, ["events.manage", "projects.manage"]);
  const [{ data: versionRows, error: versionError }, availableEvents] =
    await Promise.all([
      supabase.rpc("list_homepage_content_versions"),
      listPublishedEvents(),
    ]);
  if (versionError) {
    throw new Error(`Unable to load homepage revisions: ${versionError.message}`);
  }
  const versions = versionListSchema.parse(versionRows ?? []);

  let content = parsedDefaultHomepageContent;
  const sourceId = params.source ?? versions[0]?.id;
  if (sourceId) {
    if (!uuidSchema.safeParse(sourceId).success) {
      notFound();
    }

    const { data, error } = await supabase.rpc("get_homepage_content_version", {
      target_id: sourceId,
    });
    if (error) {
      if (error.code === "22023") notFound();
      throw new Error(`Unable to load homepage revision: ${error.message}`);
    }
    content = homepageContentSchema.parse(data);
  }

  const savedMessage = params.saved === "draft"
    ? "Draft saved as a new revision."
    : params.saved === "publish"
      ? "Homepage revision published."
      : params.saved === "schedule"
        ? "Homepage revision scheduled."
        : null;

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <div>
        <Link className="text-sm font-semibold text-[#56d364] hover:underline" href="/admin">Administration</Link>
        <h1 className="mt-3 text-3xl font-semibold">Homepage content</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          Edit homepage copy, calls to action, section visibility and section order. Images use HTTPS URLs. Saving always creates an immutable revision; restoring an older revision creates another revision rather than overwriting history.
        </p>
      </div>

      {savedMessage ? (
        <p className="mt-6 rounded-lg border border-[#56d364]/30 bg-[#56d364]/10 px-4 py-3 text-sm text-[#9be9a8]" role="status">
          {savedMessage}
        </p>
      ) : null}

      <HomepageEditor
        availableEvents={availableEvents.map((event) => ({
          id: event.id,
          title: event.title,
          slug: event.slug,
          startsAt: event.starts_at,
        }))}
        content={content}
        canManageEvents={permissions["events.manage"]}
        canManageProjects={permissions["projects.manage"]}
        key={sourceId ?? "default"}
        previewHref={sourceId ? `/admin/homepage/preview/${sourceId}` : null}
      />

      <section className="mt-12">
        <h2 className="text-2xl font-semibold">Revision history</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">Preview any saved revision or load its content to edit and save it as a new revision.</p>
        {versions.length === 0 ? (
          <p className="mt-5 rounded-xl border border-dashed border-[var(--border)] px-5 py-8 text-sm text-[var(--muted)]">
            No saved revisions yet. The public homepage continues to use its built-in default content until you publish a revision.
          </p>
        ) : (
          <ol className="mt-5 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {versions.map((version) => (
              <li className="flex flex-wrap items-center justify-between gap-4 bg-[var(--surface)] px-4 py-4" key={version.id}>
                <div>
                  <p className="font-semibold">Revision {version.revision} <span className="ml-2 rounded-full border border-[var(--border)] px-2 py-0.5 text-xs font-medium capitalize text-[var(--muted)]">{version.status}</span></p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Created {formatVersionDate(version.created_at)}
                    {version.scheduled_at ? ` · Scheduled ${formatVersionDate(version.scheduled_at)}` : ""}
                    {version.published_at ? ` · Published ${formatVersionDate(version.published_at)}` : ""}
                  </p>
                </div>
                <div className="flex gap-4 text-sm font-semibold">
                  <Link className="text-[#56d364] hover:underline" href={`/admin/homepage/preview/${version.id}`}>Preview</Link>
                  <Link className="text-[#56d364] hover:underline" href={`/admin/homepage?source=${version.id}`}>Load as new revision</Link>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
