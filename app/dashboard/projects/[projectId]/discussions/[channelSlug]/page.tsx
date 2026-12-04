import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageShell } from "@/components/layout/page-shell";
import { MarkdownContent } from "@/components/markdown-content";
import { requireVerifiedUser } from "@/lib/auth/require-verified-user";
import { getProjectDiscussionData } from "@/lib/project-discussions";
import {
  createProjectDiscussionChannelAction,
  editProjectDiscussionMessageAction,
  postProjectDiscussionMessageAction,
} from "../actions";
import { DiscussionComposer } from "../discussion-composer";

export const instant = false;

type ProjectDiscussionPageProps = {
  params: Promise<{ projectId: string; channelSlug: string }>;
  searchParams: Promise<{
    error?: string | string[];
    post?: string | string[];
    posted?: string | string[];
    updated?: string | string[];
  }>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default async function ProjectDiscussionPage({
  params,
  searchParams,
}: ProjectDiscussionPageProps) {
  const [{ projectId, channelSlug }, query] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(projectId).success) notFound();

  await requireVerifiedUser();
  const requestedPostId = first(query.post);
  const data = await getProjectDiscussionData(projectId, channelSlug, requestedPostId);
  if (!data) notFound();

  const activeChannel = data.channels.find((channel) => channel.slug === channelSlug);
  if (data.hasAccess && !activeChannel) notFound();

  return (
    <PageShell
      title={`${data.project.title} discussions`}
      description="Coordinate with your project team in channels. Messages support Markdown, links, code, and teammate mentions."
    >
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          className="text-sm font-semibold text-[#56d364] hover:underline"
          href="/dashboard/projects"
        >
          My projects
        </Link>
        <div className="flex flex-wrap gap-4">
          <Link
            className="text-sm font-semibold text-[#56d364] hover:underline"
            href={`/dashboard/projects/${projectId}/tasks`}
          >
            Task workspace
          </Link>
          <Link
            className="text-sm font-semibold text-[#56d364] hover:underline"
            href={`/projects/${data.project.slug}`}
          >
            Public project details
          </Link>
        </div>
      </div>

      {!data.hasAccess ? (
        <section className="mt-8 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12">
          <h2 className="text-lg font-semibold">Project discussion access is limited</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            Discussions are available to active project members and authorized project managers.
            You can still read the public project information.
          </p>
        </section>
      ) : (
        <div className="mt-8 grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="space-y-5">
            <nav aria-label="Project discussion channels" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-semibold">Channels</h2>
              <ul className="mt-3 space-y-1">
                {data.channels.map((channel) => (
                  <li key={channel.id}>
                    <Link
                      aria-current={channel.slug === channelSlug ? "page" : undefined}
                      className={`block rounded-md px-3 py-2 text-sm ${
                        channel.slug === channelSlug
                          ? "bg-[#1f6f3a] font-semibold text-white"
                          : "text-[var(--muted)] hover:bg-[var(--background)] hover:text-[var(--foreground)]"
                      }`}
                      href={`/dashboard/projects/${projectId}/discussions/${channel.slug}`}
                    >
                      # {channel.title}
                    </Link>
                  </li>
                ))}
              </ul>
              {data.channels.length === 0 && (
                <p className="mt-3 text-sm text-[var(--muted)]">No discussion channels are available.</p>
              )}
            </nav>

            {data.canManage && data.project.status !== "archived" && (
              <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <summary className="cursor-pointer text-sm font-semibold">Create a channel</summary>
                <form
                  action={createChannelAction(projectId)}
                  className="mt-4 space-y-3"
                >
                  <label className="block text-xs font-medium">
                    Channel ID
                    <input
                      className="mt-1 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm"
                      maxLength={60}
                      name="slug"
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      placeholder="release-planning"
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium">
                    Channel name
                    <input
                      className="mt-1 h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm"
                      maxLength={80}
                      name="title"
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium">
                    Description
                    <textarea
                      className="mt-1 min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-2 text-sm"
                      maxLength={500}
                      name="description"
                    />
                  </label>
                  <button className="min-h-10 rounded-md border border-[var(--border)] px-3 text-xs font-semibold hover:border-[#56d364]" type="submit">
                    Create channel
                  </button>
                </form>
              </details>
            )}
          </aside>

          <section aria-labelledby="discussion-channel-title" className="min-w-0">
            {data.project.status === "archived" && (
              <p className="mb-5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
                This project is archived. Discussion messages are available as read-only history.
              </p>
            )}
            {first(query.error) && (
              <p aria-live="polite" className="mb-5 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
                {first(query.error)}
              </p>
            )}
            {first(query.posted) === "1" && (
              <p aria-live="polite" className="mb-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
                Message posted.
              </p>
            )}
            {first(query.updated) === "1" && (
              <p aria-live="polite" className="mb-5 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
                Message updated.
              </p>
            )}

            <header className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                {data.project.status === "archived" ? "Read-only" : "Project channel"}
              </p>
              <h2 className="mt-2 text-xl font-semibold" id="discussion-channel-title">
                # {activeChannel?.title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                {activeChannel?.description || "Project team discussion."}
              </p>
            </header>

            {data.totalPosts > data.posts.length && (
              <p className="mt-4 rounded-md border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-100" role="status">
                Showing the latest {data.posts.length} messages in this channel.
              </p>
            )}

            <ol aria-label="Discussion messages" className="mt-5 space-y-4">
              {data.posts.map((post) => {
                const authorName = post.author_id
                  ? data.memberNames[post.author_id] || "Former or private member"
                  : "Former member";
                const postMentions = data.mentions.filter((mention) => mention.post_id === post.id);
                const postHistory = data.history.filter((entry) => entry.post_id === post.id);
                const canEdit = data.project.status !== "archived" && (
                  post.author_id === data.viewerId || data.canManage
                );
                const editAction = editProjectDiscussionMessageAction.bind(null, projectId, channelSlug);

                const isFocused = data.focusedPostId === post.id;

                return (
                  <li id={`post-${post.id}`} key={post.id}>
                    <article
                      className={`rounded-xl border bg-[var(--surface)] p-5 ${
                        isFocused
                          ? "border-[#56d364] ring-1 ring-[#56d364]/40"
                          : "border-[var(--border)]"
                      }`}
                    >
                      <header className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold">{authorName}</h3>
                            {isFocused ? (
                              <span className="rounded border border-[#56d364]/50 bg-[#1f6f3a]/30 px-2 py-0.5 text-xs font-medium text-[#56d364]">
                                Linked message
                              </span>
                            ) : null}
                          </div>
                          <time className="mt-1 block text-xs text-[var(--muted)]" dateTime={post.created_at}>
                            {displayDate(post.created_at)}
                          </time>
                        </div>
                        {post.edited_at && (
                          <span className="text-xs text-[var(--muted)]">
                            Edited {displayDate(post.edited_at)}
                          </span>
                        )}
                      </header>
                      <div className="mt-4">
                        <MarkdownContent body={post.body_markdown} memberNames={data.memberNames} />
                      </div>

                      {postMentions.length > 0 && (
                        <p className="mt-4 text-xs text-[var(--muted)]">
                          Mentioned: {postMentions.map((mention) =>
                            data.memberNames[mention.user_id] || "Private profile",
                          ).join(", ")}
                        </p>
                      )}

                      {postHistory.length > 0 && (
                        <details className="mt-4 border-t border-[var(--border)] pt-3">
                          <summary className="cursor-pointer text-xs font-semibold text-[var(--muted)]">
                            Activity ({postHistory.length})
                          </summary>
                          <ul className="mt-2 space-y-1 text-xs text-[var(--muted)]">
                            {postHistory.map((entry) => (
                              <li key={entry.id}>
                                {entry.action === "posted" ? "Posted" : "Edited"} by{" "}
                                {entry.actor_id ? data.memberNames[entry.actor_id] || "Project member" : "Former member"} ·{" "}
                                <time dateTime={entry.changed_at}>{displayDate(entry.changed_at)}</time>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      {canEdit && (
                        <details className="mt-4 border-t border-[var(--border)] pt-3">
                          <summary className="cursor-pointer text-xs font-semibold text-[var(--muted)]">
                            Edit message
                          </summary>
                          <div className="mt-4">
                            <DiscussionComposer
                              action={editAction}
                              initialBody={post.body_markdown}
                              memberNames={data.memberNames}
                              members={data.members}
                              postId={post.id}
                              submitLabel="Save changes"
                              title="Edit message"
                            />
                          </div>
                        </details>
                      )}
                    </article>
                  </li>
                );
              })}
            </ol>

            {data.posts.length === 0 && (
              <div className="mt-5 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
                <h3 className="font-semibold">No messages yet</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">Start the conversation with your project team.</p>
              </div>
            )}

            {data.project.status !== "archived" && (
              <section className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <DiscussionComposer
                  action={postAction(projectId, channelSlug)}
                  memberNames={data.memberNames}
                  members={data.members}
                  submitLabel="Post message"
                  title="Write a message"
                />
              </section>
            )}
          </section>
        </div>
      )}
    </PageShell>
  );
}

function createChannelAction(projectId: string) {
  return createProjectDiscussionChannelAction.bind(null, projectId);
}

function postAction(projectId: string, channelSlug: string) {
  return postProjectDiscussionMessageAction.bind(null, projectId, channelSlug);
}
