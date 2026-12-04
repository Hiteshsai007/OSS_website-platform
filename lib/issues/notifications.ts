import type { SupabaseClient } from "@supabase/supabase-js";

export function extractMentionUsernames(markdown: string): string[] {
  const withoutCode = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]+`/g, " ");
  const matches = withoutCode.matchAll(/(?:^|[\s(])@([a-zA-Z0-9][a-zA-Z0-9_-]{1,38})/g);
  const handles = new Set<string>();
  for (const match of matches) {
    if (match[1]) {
      handles.add(match[1].toLowerCase());
    }
  }
  return [...handles].slice(0, 20);
}

export async function dispatchIssueNotifications(
  secretSupabase: SupabaseClient,
  {
    actorUserId,
    projectId,
    issueId,
    recipientUserIds,
    mentionedUsernames = [],
    isInternal = false,
    title,
    body,
    href,
  }: {
    actorUserId: string | null;
    projectId: string;
    issueId: string;
    recipientUserIds: string[];
    mentionedUsernames?: string[];
    isInternal?: boolean;
    title: string;
    body: string;
    href: string;
  },
) {
  const candidates = new Set<string>(recipientUserIds.filter(Boolean));

  const { data: watchers } = await secretSupabase
    .from("issue_watchers")
    .select("user_id")
    .eq("issue_id", issueId);

  for (const watcher of watchers ?? []) {
    candidates.add(watcher.user_id);
  }

  if (mentionedUsernames.length > 0) {
    const [{ data: profiles }, { data: ghAccounts }] = await Promise.all([
      secretSupabase
        .from("profiles")
        .select("id, username")
        .in("username", mentionedUsernames),
      secretSupabase
        .from("github_accounts")
        .select("user_id, username")
        .is("disconnected_at", null),
    ]);

    for (const profile of profiles ?? []) {
      candidates.add(profile.id);
    }
    for (const gh of ghAccounts ?? []) {
      if (mentionedUsernames.includes(gh.username.toLowerCase())) {
        candidates.add(gh.user_id);
      }
    }
  }

  if (actorUserId) {
    candidates.delete(actorUserId);
  }

  let finalRecipients = [...candidates];
  if (finalRecipients.length === 0) return;

  const { data: issueAccess } = await secretSupabase
    .from("issues")
    .select(
      "is_confidential, reporter_user_id, assignee_user_id, project:projects(visibility), repository:project_repositories(is_private, is_active)",
    )
    .eq("id", issueId)
    .maybeSingle();

  if (!issueAccess) return;

  const projectMeta = Array.isArray(issueAccess.project) ? issueAccess.project[0] : issueAccess.project;
  const repoMeta = Array.isArray(issueAccess.repository) ? issueAccess.repository[0] : issueAccess.repository;
  if (repoMeta && repoMeta.is_active === false) return;

  const isConfidentialIssue = isInternal || Boolean(issueAccess.is_confidential);
  const requiresProjectMembership =
    Boolean(repoMeta?.is_private) || projectMeta?.visibility === "members";

  if (isInternal) {
    const { data: maintainers } = await secretSupabase
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .in("role", ["lead", "maintainer"])
      .eq("status", "active");
    const allowedSet = new Set((maintainers ?? []).map((m) => m.user_id));
    finalRecipients = finalRecipients.filter((uid) => allowedSet.has(uid));
  } else if (isConfidentialIssue) {
    const { data: maintainers } = await secretSupabase
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .in("role", ["lead", "maintainer"])
      .eq("status", "active");
    const allowedSet = new Set((maintainers ?? []).map((m) => m.user_id));
    if (issueAccess.reporter_user_id) allowedSet.add(issueAccess.reporter_user_id);
    if (issueAccess.assignee_user_id) allowedSet.add(issueAccess.assignee_user_id);
    finalRecipients = finalRecipients.filter((uid) => allowedSet.has(uid));
  } else if (requiresProjectMembership) {
    const { data: members } = await secretSupabase
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .eq("status", "active");
    const allowedSet = new Set((members ?? []).map((m) => m.user_id));
    finalRecipients = finalRecipients.filter((uid) => allowedSet.has(uid));
  }

  if (finalRecipients.length > 0) {
    const { data: activeProfiles } = await secretSupabase
      .from("profiles")
      .select("id")
      .in("id", finalRecipients)
      .eq("account_status", "active");
    const activeSet = new Set((activeProfiles ?? []).map((p) => p.id));
    finalRecipients = finalRecipients.filter((uid) => activeSet.has(uid));
  }

  if (finalRecipients.length === 0) return;

  const { data: prefs } = await secretSupabase
    .from("notification_preferences")
    .select("user_id, in_app_enabled")
    .eq("category", "projects")
    .in("user_id", finalRecipients);

  const disabledUsers = new Set(
    (prefs ?? []).filter((pref) => pref.in_app_enabled === false).map((pref) => pref.user_id),
  );

  const notifications = finalRecipients
    .filter((uid) => !disabledUsers.has(uid))
    .map((uid) => ({
      user_id: uid,
      category: "projects",
      title: title.slice(0, 140),
      body: body.slice(0, 400),
      href,
    }));

  if (notifications.length > 0) {
    await secretSupabase.from("notifications").insert(notifications);
  }
}
