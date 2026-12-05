import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireProjectManager } from "@/lib/auth/require-project-manager";
import { projectColumns, projectRowSchema, projectStatusLabel } from "@/lib/projects";
import { projectMemberRowSchema, projectMemberRoles } from "@/lib/project-task-schema";
import { addProjectMemberAction, removeProjectMemberAction, setProjectMemberRoleAction } from "./actions";

export const instant = false;

const profileSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().nullable(),
});

type ProjectMembersPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    q?: string | string[];
    saved?: string | string[];
    error?: string | string[];
  }>;
};

function roleLabel(role: string): string {
  return role.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProjectMembersPage({
  params,
  searchParams,
}: ProjectMembersPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await requireProjectManager();
  const [projectResult, memberResult] = await Promise.all([
    supabase.from("projects").select(projectColumns).eq("id", id).maybeSingle(),
    supabase
      .from("project_members")
      .select("id, user_id, role, status, joined_at")
      .eq("project_id", id)
      .order("joined_at", { ascending: false }),
  ]);
  if (projectResult.error) {
    throw new Error(`Unable to load project details: ${projectResult.error.message}`);
  }
  if (memberResult.error) {
    throw new Error(`Unable to load project team: ${memberResult.error.message}`);
  }

  const project = projectResult.data ? projectRowSchema.parse(projectResult.data) : null;
  if (!project) notFound();
  const members = z.array(projectMemberRowSchema).parse(memberResult.data ?? []);
  const activeMemberIds = new Set(
    members.filter((member) => member.status === "active").map((member) => member.user_id),
  );
  const memberIds = [...new Set(members.map((member) => member.user_id))];
  const savedMessage = first(query.saved);
  const errorMessage = first(query.error);
  const candidateQuery = (first(query.q) ?? "").replace(/[%_]/g, "").trim().slice(0, 80);

  let candidatesQuery = supabase
    .from("profiles")
    .select("id, display_name")
    .eq("profile_visibility", "public")
    .order("display_name", { ascending: true })
    .limit(100);
  if (candidateQuery) {
    candidatesQuery = candidatesQuery.ilike("display_name", `%${candidateQuery}%`);
  }

  const [memberProfilesResult, candidatesResult] = await Promise.all([
    memberIds.length > 0
      ? supabase.from("profiles").select("id, display_name").in("id", memberIds)
      : Promise.resolve({ data: [], error: null }),
    candidatesQuery,
  ]);
  if (memberProfilesResult.error) {
    throw new Error(`Unable to load visible project member names: ${memberProfilesResult.error.message}`);
  }
  if (candidatesResult.error) {
    throw new Error(`Unable to search public user profiles: ${candidatesResult.error.message}`);
  }

  const memberNames = new Map(
    z.array(profileSchema).parse(memberProfilesResult.data ?? [])
      .map((profile) => [profile.id, profile.display_name?.trim() || null]),
  );
  const candidates = z.array(profileSchema).parse(candidatesResult.data ?? [])
    .filter((profile) => !activeMemberIds.has(profile.id));

  return (
    <main className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
      <Link className="text-sm font-semibold text-[#56d364] hover:underline" href={`/admin/projects/${id}`}>
        Back to project
      </Link>
      <header className="mt-3">
        <p className="text-sm text-[var(--muted)]">{project.title} · {projectStatusLabel(project.status)}</p>
        <h1 className="mt-1 text-3xl font-semibold">Manage project team</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Add verified accounts, set team roles, and remove access when a member leaves. Task assignments are cleared when access is removed.
        </p>
        <div className="mt-3">
          <Link
            className="text-sm font-semibold text-[#56d364] hover:underline"
            href={`/dashboard/projects/${id}/requests`}
          >
            Review participation requests
          </Link>
        </div>
      </header>

      {savedMessage && (
        <p aria-live="polite" className="mt-6 rounded-md border border-green-500/40 bg-green-950/20 px-4 py-3 text-sm text-green-200" role="status">
          {savedMessage}
        </p>
      )}
      {errorMessage && (
        <p aria-live="polite" className="mt-6 rounded-md border border-red-500/50 bg-red-950/30 px-4 py-3 text-sm text-red-200" role="alert">
          {errorMessage}
        </p>
      )}

      {project.status === "archived" ? (
        <p className="mt-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
          Archived projects are read-only, so team membership cannot be changed.
        </p>
      ) : (
        <section aria-labelledby="add-member-heading" className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
          <h2 className="text-lg font-semibold" id="add-member-heading">Add a project member</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
            Accounts with public profiles are listed. Only verified email accounts can be added; private profiles remain private and cannot be selected here.
          </p>
          <form action={`/admin/projects/${id}/members`} className="mt-5 flex flex-wrap items-end gap-3" method="get">
            <label className="min-w-56 flex-1 text-sm font-medium">
              Search public profiles
              <input
                className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm"
                defaultValue={candidateQuery}
                maxLength={80}
                name="q"
                type="search"
              />
            </label>
            <button className="min-h-11 rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--background)]" type="submit">
              Search
            </button>
          </form>
          {candidates.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--muted)]">
              No eligible public profiles match this search. Ask the person to verify their email and make their profile public before adding them.
            </p>
          ) : (
            <form action={addProjectMemberAction.bind(null, id)} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
              <label className="text-sm font-medium">
                Account
                <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" name="user_id" required>
                  <option value="">Choose a public profile</option>
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.display_name?.trim() || `Account ${candidate.id.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Role
                <select className="mt-2 h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm" defaultValue="contributor" name="role">
                  {projectMemberRoles.map((role) => (
                    <option key={role} value={role}>{roleLabel(role)}</option>
                  ))}
                </select>
              </label>
              <button className="min-h-11 rounded-md bg-[#1f6f3a] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#238636] disabled:opacity-60" type="submit">
                Add member
              </button>
            </form>
          )}
        </section>
      )}

      <section aria-labelledby="team-heading" className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold" id="team-heading">Team members</h2>
          <p className="text-sm text-[var(--muted)]">{members.filter((member) => member.status === "active").length} active</p>
        </div>
        {members.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-[var(--border)] px-5 py-10 text-center text-sm text-[var(--muted)]">
            No project members have been added yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {members.map((member) => (
              <li className="flex flex-wrap items-start justify-between gap-5 bg-[var(--surface)] px-5 py-5 first:rounded-t-xl last:rounded-b-xl" key={member.id}>
                <div>
                  <h3 className="font-semibold">
                    {memberNames.get(member.user_id) || `Account ${member.user_id.slice(0, 8)}`}
                  </h3>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {roleLabel(member.role)} · {roleLabel(member.status)}
                    {member.status === "active" && (
                      <>
                        {" · Joined "}
                        <time dateTime={member.joined_at}>
                          {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(member.joined_at))}
                        </time>
                      </>
                    )}
                  </p>
                </div>
                {project.status !== "archived" && member.status === "active" && (
                  <div className="flex flex-wrap items-start gap-4">
                    <form action={setProjectMemberRoleAction.bind(null, id, member.user_id)} className="flex items-end gap-2">
                      <label className="text-xs font-medium text-[var(--muted)]">
                        Change role
                        <select className="mt-1 h-10 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)]" defaultValue={member.role} name="role">
                          {projectMemberRoles.map((role) => (
                            <option key={role} value={role}>{roleLabel(role)}</option>
                          ))}
                        </select>
                      </label>
                      <button className="min-h-10 rounded-md border border-[var(--border)] px-3 text-sm font-semibold hover:bg-[var(--background)]" type="submit">
                        Save
                      </button>
                    </form>
                    <details className="text-sm">
                      <summary className="min-h-10 cursor-pointer py-2 font-semibold text-red-300">Remove access</summary>
                      <form action={removeProjectMemberAction.bind(null, id, member.user_id)} className="mt-2 rounded-md border border-red-500/30 p-3">
                        <label className="flex max-w-xs items-start gap-2 text-xs leading-5 text-[var(--muted)]">
                          <input className="mt-1 size-4 accent-red-500" name="confirm" required type="checkbox" />
                          I confirm this member should lose project access and have task assignments cleared.
                        </label>
                        <button className="mt-3 rounded-md bg-red-700 px-3 py-2 text-xs font-semibold text-white hover:bg-red-600" type="submit">
                          Remove member
                        </button>
                      </form>
                    </details>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
