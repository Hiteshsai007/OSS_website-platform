-- Contribution scoring, historical leaderboard snapshots, and automated/manual achievements (Issue #27)

insert into public.permissions (key, description) values
  ('achievements.manage', 'Create achievement definitions and award or revoke contributor achievements'),
  ('leaderboard.manage', 'Recalculate verified contribution scores and publish leaderboard snapshots')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('achievements.manage', 'leaderboard.manage')
where r.key in ('president', 'vice_president', 'tech_lead')
on conflict do nothing;

-- Helper: verify authenticated user with confirmed email, AAL2 MFA, and required permission
create or replace function public.can_manage_recognition(required_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and public.has_permission(required_permission);
$$;

revoke all on function public.can_manage_recognition(text) from public, anon;
grant execute on function public.can_manage_recognition(text) to authenticated;

-- 1. Verified, deduplicated contribution score events (never raw commit counts)
create table public.contribution_score_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in (
    'merged_pr',
    'pr_review',
    'approved_contribution_request',
    'completed_project_task',
    'event_attendance',
    'event_certificate'
  )),
  source_ref text not null check (char_length(btrim(source_ref)) between 1 and 200),
  title text not null check (char_length(btrim(title)) between 1 and 500),
  source_url text check (source_url is null or source_url ~ '^https://[^[:space:]]+$'),
  points_base integer not null check (points_base > 0 and points_base <= 100),
  points_awarded integer not null check (points_awarded >= 0 and points_awarded <= points_base),
  cap_reason text check (cap_reason is null or cap_reason in ('daily_category_cap', 'source_revoked')),
  methodology_version text not null default 'v1' check (char_length(btrim(methodology_version)) between 1 and 32),
  occurred_at timestamptz not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  unique (source_type, source_ref)
);

create index contribution_score_events_user_occurred_idx
  on public.contribution_score_events (user_id, occurred_at desc);
create index contribution_score_events_occurred_idx
  on public.contribution_score_events (occurred_at desc);

alter table public.contribution_score_events enable row level security;

create policy contribution_score_events_owner_read
on public.contribution_score_events for select to authenticated
using (user_id = (select auth.uid()));

create policy contribution_score_events_manager_read
on public.contribution_score_events for select to authenticated
using (
  public.has_permission('leaderboard.manage')
  or public.has_permission('achievements.manage')
);

revoke all on public.contribution_score_events from anon, authenticated;
grant select on public.contribution_score_events to authenticated;
grant select, insert, update on public.contribution_score_events to service_role;

-- 2. Historical leaderboard snapshots (all_time, monthly, yearly)
create table public.leaderboard_snapshots (
  id uuid primary key default gen_random_uuid(),
  period_type text not null check (period_type in ('all_time', 'monthly', 'yearly')),
  period_key text not null check (
    (period_type = 'all_time' and period_key = 'all-time')
    or (period_type = 'monthly' and period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
    or (period_type = 'yearly' and period_key ~ '^[0-9]{4}$')
  ),
  period_label text not null check (char_length(btrim(period_label)) between 1 and 80),
  period_start timestamptz,
  period_end timestamptz,
  methodology_version text not null default 'v1',
  status text not null default 'published' check (status in ('published', 'superseded')),
  total_scored_contributors integer not null default 0 check (total_scored_contributors >= 0),
  public_contributors integer not null default 0 check (public_contributors >= 0),
  trigger_source text not null default 'scheduled_cron'
    check (trigger_source in ('scheduled_cron', 'manual_admin')),
  generated_by uuid references auth.users(id) on delete set null,
  generated_at timestamptz not null default now(),
  check (period_end is null or period_start is null or period_end >= period_start)
);

create index leaderboard_snapshots_period_lookup_idx
  on public.leaderboard_snapshots (period_type, period_key, status, generated_at desc);

create unique index leaderboard_snapshots_one_published_per_period_idx
  on public.leaderboard_snapshots (period_type, period_key)
  where status = 'published';

alter table public.leaderboard_snapshots enable row level security;

create policy leaderboard_snapshots_public_read
on public.leaderboard_snapshots for select to anon, authenticated
using (status = 'published');

create policy leaderboard_snapshots_manager_read
on public.leaderboard_snapshots for select to authenticated
using (
  public.has_permission('leaderboard.manage')
  or public.has_permission('achievements.manage')
);

revoke all on public.leaderboard_snapshots from anon, authenticated;
grant select on public.leaderboard_snapshots to anon, authenticated;
grant select, insert, update on public.leaderboard_snapshots to service_role;

-- 3. Snapshot entries with live opt-out & profile visibility enforcement
create table public.leaderboard_snapshot_entries (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.leaderboard_snapshots(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rank integer check (rank is null or rank > 0),
  is_publicly_ranked boolean not null default true,
  entry_visibility text not null check (entry_visibility in ('public', 'members', 'private')),
  display_name_snapshot text not null check (char_length(btrim(display_name_snapshot)) between 1 and 120),
  username_snapshot text,
  total_points integer not null default 0 check (total_points >= 0),
  merged_pr_points integer not null default 0 check (merged_pr_points >= 0),
  pr_review_points integer not null default 0 check (pr_review_points >= 0),
  contribution_request_points integer not null default 0 check (contribution_request_points >= 0),
  task_points integer not null default 0 check (task_points >= 0),
  event_points integer not null default 0 check (event_points >= 0),
  verified_activity_count integer not null default 0 check (verified_activity_count >= 0),
  breakdown jsonb not null default '{}'::jsonb check (jsonb_typeof(breakdown) = 'object'),
  created_at timestamptz not null default now(),
  unique (snapshot_id, user_id),
  check ((is_publicly_ranked and rank is not null) or (not is_publicly_ranked and rank is null))
);

create index leaderboard_snapshot_entries_rank_idx
  on public.leaderboard_snapshot_entries (snapshot_id, rank asc)
  where is_publicly_ranked;
create index leaderboard_snapshot_entries_user_idx
  on public.leaderboard_snapshot_entries (user_id, created_at desc);

alter table public.leaderboard_snapshot_entries enable row level security;

-- Owner always sees their own snapshot history (even when opted out of public leaderboard)
create policy leaderboard_snapshot_entries_owner_read
on public.leaderboard_snapshot_entries for select to authenticated
using (user_id = (select auth.uid()));

-- Public readers only see opted-in, active, public-profile contributors in published snapshots
create policy leaderboard_snapshot_entries_public_read
on public.leaderboard_snapshot_entries for select to anon, authenticated
using (
  is_publicly_ranked
  and entry_visibility = 'public'
  and exists (
    select 1
    from public.leaderboard_snapshots ls
    where ls.id = leaderboard_snapshot_entries.snapshot_id
      and ls.status = 'published'
  )
  and exists (
    select 1
    from public.profiles pr
    where pr.id = leaderboard_snapshot_entries.user_id
      and pr.account_status = 'active'
      and pr.leaderboard_visible = true
      and pr.profile_visibility = 'public'
  )
);

-- Active club members can also see members-visible opted-in contributors
create policy leaderboard_snapshot_entries_member_read
on public.leaderboard_snapshot_entries for select to authenticated
using (
  is_publicly_ranked
  and entry_visibility in ('public', 'members')
  and public.is_active_member((select auth.uid()))
  and exists (
    select 1
    from public.leaderboard_snapshots ls
    where ls.id = leaderboard_snapshot_entries.snapshot_id
      and ls.status = 'published'
  )
  and exists (
    select 1
    from public.profiles pr
    where pr.id = leaderboard_snapshot_entries.user_id
      and pr.account_status = 'active'
      and pr.leaderboard_visible = true
      and pr.profile_visibility in ('public', 'members')
  )
);

create policy leaderboard_snapshot_entries_manager_read
on public.leaderboard_snapshot_entries for select to authenticated
using (
  public.has_permission('leaderboard.manage')
  or public.has_permission('achievements.manage')
);

revoke all on public.leaderboard_snapshot_entries from anon, authenticated;
grant select on public.leaderboard_snapshot_entries to anon, authenticated;
grant select, insert, update on public.leaderboard_snapshot_entries to service_role;

-- 4. Achievement definitions (automated & manual)
create table public.achievement_definitions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  description text not null check (char_length(btrim(description)) between 5 and 1000),
  category text not null check (category in ('code', 'review', 'community', 'events', 'leadership', 'milestone')),
  award_source text not null check (award_source in ('automated', 'manual')),
  criteria_summary text not null check (char_length(btrim(criteria_summary)) between 5 and 500),
  rule_key text unique check (
    rule_key is null
    or rule_key in (
      'merged_pr_count',
      'pr_review_count',
      'event_attendance_count',
      'completed_task_count',
      'all_time_score_points'
    )
    or rule_key ~ '^(merged_pr_count|pr_review_count|event_attendance_count|completed_task_count|all_time_score_points):[1-9][0-9]*$'
  ),
  rule_threshold integer check (rule_threshold is null or rule_threshold > 0),
  badge_icon text not null default 'award' check (badge_icon in (
    'award', 'git-pull-request', 'eye', 'calendar-check', 'trophy', 'sparkles', 'shield-check', 'flame'
  )),
  badge_tone text not null default 'accent' check (badge_tone in ('accent', 'success', 'warning', 'neutral')),
  default_visibility text not null default 'public' check (default_visibility in ('public', 'members', 'private')),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (award_source = 'manual' and rule_key is null)
    or (award_source = 'automated' and rule_key is not null and rule_threshold is not null)
  )
);

create trigger achievement_definitions_set_updated_at
before update on public.achievement_definitions
for each row execute function public.set_updated_at();

alter table public.achievement_definitions enable row level security;

create policy achievement_definitions_public_read
on public.achievement_definitions for select to anon, authenticated
using (is_active = true);

create policy achievement_definitions_manager_read
on public.achievement_definitions for select to authenticated
using (public.has_permission('achievements.manage'));

revoke all on public.achievement_definitions from anon, authenticated;
grant select on public.achievement_definitions to anon, authenticated;
grant select, insert, update on public.achievement_definitions to service_role;

-- Seed transparent baseline achievement definitions
insert into public.achievement_definitions (
  slug, title, description, category, award_source, criteria_summary,
  rule_key, rule_threshold, badge_icon, badge_tone, default_visibility
) values
  (
    'first-merged-pr',
    'First Merged Pull Request',
    'Landed your first verified pull request in a synced OSS Club repository.',
    'code',
    'automated',
    'At least 1 merged pull request in a synced OSS Club repository.',
    'merged_pr_count:1',
    1,
    'git-pull-request',
    'success',
    'public'
  ),
  (
    'open-source-builder',
    'Open Source Builder',
    'Delivered five or more verified pull requests across club repositories.',
    'code',
    'automated',
    'At least 5 merged pull requests in synced OSS Club repositories.',
    'merged_pr_count:5',
    5,
    'flame',
    'accent',
    'public'
  ),
  (
    'thoughtful-reviewer',
    'Thoughtful Reviewer',
    'Helped peers ship better code through substantive pull request reviews.',
    'review',
    'automated',
    'At least 3 verified non-self pull request reviews.',
    'pr_review_count:3',
    3,
    'eye',
    'accent',
    'public'
  ),
  (
    'event-participant',
    'Active Event Participant',
    'Participated in club workshops, sprints, or technical sessions with verified attendance.',
    'events',
    'automated',
    'Verified attendance at 3 or more OSS Club events.',
    'event_attendance_count:3',
    3,
    'calendar-check',
    'success',
    'public'
  ),
  (
    'century-contributor',
    'Century Contributor',
    'Earned 100 or more verified contribution points across code, reviews, tasks, and events.',
    'milestone',
    'automated',
    'Reach 100 all-time verified contribution points under the published methodology.',
    'all_time_score_points:100',
    100,
    'trophy',
    'warning',
    'public'
  ),
  (
    'community-mentor',
    'Community Mentor',
    'Recognized by club leadership for mentoring new contributors and strengthening club projects.',
    'leadership',
    'manual',
    'Awarded by authorized club leadership for sustained mentorship and community stewardship.',
    null,
    null,
    'shield-check',
    'accent',
    'public'
  )
on conflict (slug) do nothing;

-- 5. User achievement awards (with date, description, source, visibility, issuer, revocation history)
create table public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  achievement_id uuid not null references public.achievement_definitions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  award_source text not null check (award_source in ('automated', 'manual')),
  awarded_at timestamptz not null default now(),
  description text not null check (char_length(btrim(description)) between 3 and 1000),
  evidence_url text check (
    evidence_url is null
    or evidence_url ~ '^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]{1,5})?(/[^[:space:]]*)?$'
  ),
  visibility text not null default 'public' check (visibility in ('public', 'members', 'private')),
  issuer_id uuid references auth.users(id) on delete set null,
  issuer_label text not null check (char_length(btrim(issuer_label)) between 2 and 120),
  status text not null default 'active' check (status in ('active', 'revoked')),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revocation_reason text check (revocation_reason is null or char_length(revocation_reason) <= 500),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (achievement_id, user_id),
  check (
    (status = 'active' and revoked_at is null and revoked_by is null)
    or (status = 'revoked' and revoked_at is not null and revocation_reason is not null)
  )
);

create index user_achievements_user_awarded_idx
  on public.user_achievements (user_id, status, awarded_at desc);
create index user_achievements_definition_status_idx
  on public.user_achievements (achievement_id, status, awarded_at desc);

create trigger user_achievements_set_updated_at
before update on public.user_achievements
for each row execute function public.set_updated_at();

alter table public.user_achievements enable row level security;

create policy user_achievements_owner_read
on public.user_achievements for select to authenticated
using (user_id = (select auth.uid()));

create policy user_achievements_public_read
on public.user_achievements for select to anon, authenticated
using (
  status = 'active'
  and visibility = 'public'
  and exists (
    select 1
    from public.profiles pr
    where pr.id = user_achievements.user_id
      and pr.account_status = 'active'
      and pr.profile_visibility = 'public'
  )
);

create policy user_achievements_member_read
on public.user_achievements for select to authenticated
using (
  status = 'active'
  and visibility in ('public', 'members')
  and public.is_active_member((select auth.uid()))
  and exists (
    select 1
    from public.profiles pr
    where pr.id = user_achievements.user_id
      and pr.account_status = 'active'
      and pr.profile_visibility in ('public', 'members')
  )
);

create policy user_achievements_manager_read
on public.user_achievements for select to authenticated
using (public.has_permission('achievements.manage'));

revoke all on public.user_achievements from anon, authenticated;
grant select on public.user_achievements to anon, authenticated;
grant select, insert, update on public.user_achievements to service_role;

-- Allow recipients (and public/member viewers of visible active awards) to read definitions
-- for existing earned achievements even after an admin deactivates the definition.
create policy achievement_definitions_recipient_read
on public.achievement_definitions for select to authenticated
using (
  exists (
    select 1
    from public.user_achievements ua
    where ua.achievement_id = achievement_definitions.id
      and ua.user_id = (select auth.uid())
  )
);

create policy achievement_definitions_visible_award_read
on public.achievement_definitions for select to anon, authenticated
using (
  exists (
    select 1
    from public.user_achievements ua
    where ua.achievement_id = achievement_definitions.id
      and ua.status = 'active'
  )
);

-- 5b. Durable PR review history table & capture trigger so multiple reviewers between cron runs never overwrite each other
create table public.github_pr_reviews (
  id uuid primary key default gen_random_uuid(),
  github_item_id bigint not null references public.github_work_items(github_item_id) on delete cascade,
  github_repository_id bigint not null,
  item_number integer not null check (item_number > 0),
  reviewer_login text not null check (length(btrim(reviewer_login)) > 0),
  reviewer_login_lower text generated always as (lower(reviewer_login)) stored,
  review_state text not null check (review_state in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending')),
  reviewed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique (github_item_id, reviewer_login_lower)
);

create index github_pr_reviews_item_idx
  on public.github_pr_reviews (github_item_id, reviewed_at desc);
create index github_pr_reviews_reviewer_idx
  on public.github_pr_reviews (reviewer_login_lower, reviewed_at desc);

alter table public.github_pr_reviews enable row level security;

create policy github_pr_reviews_manager_read
on public.github_pr_reviews for select to authenticated
using (public.has_permission('leaderboard.manage'));

revoke all on public.github_pr_reviews from anon, authenticated;
grant select on public.github_pr_reviews to authenticated;
grant select, insert, update on public.github_pr_reviews to service_role;

create or replace function public.capture_github_pr_review_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.item_type = 'pull_request'
     and not new.is_deleted
     and new.reviewer_login is not null
     and length(btrim(new.reviewer_login)) > 0
     and new.review_state in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending') then
    insert into public.github_pr_reviews (
      github_item_id,
      github_repository_id,
      item_number,
      reviewer_login,
      review_state,
      reviewed_at
    ) values (
      new.github_item_id,
      new.github_repository_id,
      new.item_number,
      btrim(new.reviewer_login),
      new.review_state,
      coalesce(new.reviewed_at, new.updated_at, now())
    )
    on conflict (github_item_id, reviewer_login_lower) do update set
      review_state = case
        when excluded.reviewed_at >= public.github_pr_reviews.reviewed_at
          then excluded.review_state
        else public.github_pr_reviews.review_state
      end,
      reviewed_at = greatest(public.github_pr_reviews.reviewed_at, excluded.reviewed_at);
  end if;
  return new;
end;
$$;

create trigger github_work_items_capture_pr_reviews
after insert or update of reviewer_login, review_state, reviewed_at, is_deleted
on public.github_work_items
for each row execute function public.capture_github_pr_review_history();

-- Backfill existing PR reviews already present on github_work_items
insert into public.github_pr_reviews (
  github_item_id,
  github_repository_id,
  item_number,
  reviewer_login,
  review_state,
  reviewed_at
)
select
  wi.github_item_id,
  wi.github_repository_id,
  wi.item_number,
  btrim(wi.reviewer_login),
  wi.review_state,
  coalesce(wi.reviewed_at, wi.updated_at, now())
from public.github_work_items wi
where wi.item_type = 'pull_request'
  and not wi.is_deleted
  and wi.reviewer_login is not null
  and length(btrim(wi.reviewer_login)) > 0
  and wi.review_state in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending')
on conflict (github_item_id, reviewer_login_lower) do nothing;

-- Extend process_github_activity_delivery so out-of-order pull_request_review webhooks and
-- reconciliation deliveries always record every distinct reviewer & dismissal in github_pr_reviews
-- even when github_work_items already holds a newer review from a different contributor.
create or replace function public.process_github_activity_delivery(
  p_delivery_id text,
  p_event_name text,
  p_action text,
  p_repository jsonb,
  p_issue jsonb,
  p_pull_request jsonb,
  p_review jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_delivery boolean := false;
  repository_id bigint;
  item_data jsonb;
  item_id bigint;
  item_number_value integer;
  item_type_value text;
  item_labels text[];
  item_is_draft boolean;
  item_is_merged boolean := false;
  item_merged_at timestamptz;
  review_state_value text;
  reviewer_login_value text;
  reviewed_at_value timestamptz;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_delivery_id is null or length(p_delivery_id) not between 1 and 128 then
    raise exception 'invalid delivery id' using errcode = '22023';
  end if;
  if p_action is null or length(p_action) > 100 then
    raise exception 'invalid event action' using errcode = '22023';
  end if;
  if p_repository is null or jsonb_typeof(p_repository) <> 'object'
    or coalesce(p_repository->>'id', '') !~ '^[1-9][0-9]*$' then
    raise exception 'invalid repository data' using errcode = '22023';
  end if;
  repository_id := (p_repository->>'id')::bigint;

  if p_event_name is null or p_event_name not in ('issues', 'pull_request', 'pull_request_review') then
    raise exception 'unsupported activity event' using errcode = '22023';
  end if;

  insert into public.github_webhook_events (
    delivery_id, event_name, action, github_repository_id, outcome
  ) values (
    p_delivery_id, p_event_name, p_action, repository_id, 'processed'
  )
  on conflict (delivery_id) do nothing
  returning true into inserted_delivery;

  if not coalesce(inserted_delivery, false) then
    return false;
  end if;

  if p_event_name = 'issues' then
    item_data := p_issue;
    item_type_value := case
      when p_issue ? 'pull_request' then 'pull_request'
      else 'issue'
    end;
  elsif p_event_name = 'pull_request' or p_event_name = 'pull_request_review' then
    item_data := p_pull_request;
    item_type_value := 'pull_request';
  end if;

  if item_data is null or jsonb_typeof(item_data) <> 'object'
    or coalesce(item_data->>'id', '') !~ '^[1-9][0-9]*$'
    or coalesce(item_data->>'number', '') !~ '^[1-9][0-9]*$'
    or coalesce(item_data->>'title', '') = ''
    or length(item_data->>'title') > 500
    or coalesce(item_data->>'html_url', '') !~ '^https://github\.com/[^[:space:]]+$'
    or coalesce(item_data->>'state', '') not in ('open', 'closed')
    or coalesce(item_data->>'created_at', '') = ''
    or coalesce(item_data->>'updated_at', '') = '' then
    raise exception 'activity event is missing valid item data' using errcode = '22023';
  end if;
  if item_data ? 'labels' and jsonb_typeof(item_data->'labels') <> 'array' then
    raise exception 'invalid item labels' using errcode = '22023';
  end if;

  item_id := (item_data->>'id')::bigint;
  item_number_value := (item_data->>'number')::integer;
  select coalesce(array_agg(label->>'name'), '{}'::text[])
  into item_labels
  from jsonb_array_elements(coalesce(item_data->'labels', '[]'::jsonb)) as labels(label);

  if p_event_name = 'pull_request' then
    if coalesce(p_pull_request->>'draft', '') not in ('true', 'false')
      or coalesce(p_pull_request->>'merged', '') not in ('true', 'false') then
      raise exception 'pull request event is missing review metadata' using errcode = '22023';
    end if;
    item_is_draft := (p_pull_request->>'draft')::boolean;
    item_is_merged := (p_pull_request->>'merged')::boolean;
    item_merged_at := nullif(p_pull_request->>'merged_at', '')::timestamptz;
  end if;

  if p_event_name = 'pull_request_review' then
    if p_review is null
      or coalesce(p_review->>'state', '') not in ('approved', 'changes_requested', 'commented', 'dismissed', 'pending')
      or coalesce(p_review->>'submitted_at', '') = '' then
      raise exception 'review event is missing valid review data' using errcode = '22023';
    end if;
    review_state_value := p_review->>'state';
    reviewer_login_value := nullif(p_review#>>'{user,login}', '');
    reviewed_at_value := (p_review->>'submitted_at')::timestamptz;
  end if;

  insert into public.github_work_items as current_item (
    github_item_id, github_repository_id, item_number, item_type, title, html_url,
    state, author_login, labels, is_draft, is_merged, merged_at, closed_at,
    review_state, reviewer_login, reviewed_at, created_at, updated_at, is_deleted
  ) values (
    item_id,
    repository_id,
    item_number_value,
    item_type_value,
    item_data->>'title',
    item_data->>'html_url',
    item_data->>'state',
    nullif(item_data#>>'{user,login}', ''),
    item_labels,
    item_is_draft,
    item_is_merged,
    item_merged_at,
    nullif(item_data->>'closed_at', '')::timestamptz,
    review_state_value,
    reviewer_login_value,
    reviewed_at_value,
    (item_data->>'created_at')::timestamptz,
    (item_data->>'updated_at')::timestamptz,
    p_event_name = 'issues' and p_action = 'deleted'
  )
  on conflict (github_item_id) do update set
    github_repository_id = case
      when excluded.updated_at >= current_item.updated_at then excluded.github_repository_id
      else current_item.github_repository_id
    end,
    item_number = case
      when excluded.updated_at >= current_item.updated_at then excluded.item_number
      else current_item.item_number
    end,
    item_type = case
      when excluded.updated_at >= current_item.updated_at then excluded.item_type
      else current_item.item_type
    end,
    title = case
      when excluded.updated_at >= current_item.updated_at then excluded.title
      else current_item.title
    end,
    html_url = case
      when excluded.updated_at >= current_item.updated_at then excluded.html_url
      else current_item.html_url
    end,
    state = case
      when excluded.updated_at >= current_item.updated_at then excluded.state
      else current_item.state
    end,
    author_login = case
      when excluded.updated_at >= current_item.updated_at then excluded.author_login
      else current_item.author_login
    end,
    labels = case
      when excluded.updated_at >= current_item.updated_at then excluded.labels
      else current_item.labels
    end,
    is_draft = case
      when excluded.updated_at >= current_item.updated_at and excluded.is_draft is not null then excluded.is_draft
      else current_item.is_draft
    end,
    is_merged = current_item.is_merged or excluded.is_merged,
    merged_at = coalesce(current_item.merged_at, excluded.merged_at),
    closed_at = case
      when excluded.updated_at >= current_item.updated_at then excluded.closed_at
      else current_item.closed_at
    end,
    review_state = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.review_state
      else current_item.review_state
    end,
    reviewer_login = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.reviewer_login
      else current_item.reviewer_login
    end,
    reviewed_at = case
      when excluded.reviewed_at is not null
        and (current_item.reviewed_at is null or excluded.reviewed_at >= current_item.reviewed_at)
        then excluded.reviewed_at
      else current_item.reviewed_at
    end,
    updated_at = greatest(current_item.updated_at, excluded.updated_at),
    synced_at = now(),
    is_deleted = case
      when excluded.updated_at >= current_item.updated_at then excluded.is_deleted
      else current_item.is_deleted
    end;

  -- Durably store every pull_request_review (including out-of-order arrivals and dismissals)
  if p_event_name = 'pull_request_review'
     and reviewer_login_value is not null
     and length(btrim(reviewer_login_value)) > 0
     and review_state_value is not null
     and reviewed_at_value is not null then
    insert into public.github_pr_reviews (
      github_item_id,
      github_repository_id,
      item_number,
      reviewer_login,
      review_state,
      reviewed_at
    ) values (
      item_id,
      repository_id,
      item_number_value,
      btrim(reviewer_login_value),
      review_state_value,
      reviewed_at_value
    )
    on conflict (github_item_id, reviewer_login_lower) do update set
      review_state = case
        when excluded.reviewed_at >= public.github_pr_reviews.reviewed_at
          then excluded.review_state
        else public.github_pr_reviews.review_state
      end,
      reviewed_at = greatest(public.github_pr_reviews.reviewed_at, excluded.reviewed_at);
  end if;

  return true;
end;
$$;

revoke all on function public.process_github_activity_delivery(text, text, text, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_github_activity_delivery(text, text, text, jsonb, jsonb, jsonb, jsonb)
  to service_role;

-- 6. Scheduled & admin-triggered recalculation function
create or replace function public.recalculate_contribution_scores_and_snapshots(
  p_reference_time timestamptz default now(),
  p_trigger_source text default 'scheduled_cron'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  is_service boolean := (auth.role() = 'service_role');
  ref_time timestamptz := coalesce(p_reference_time, now());
  month_start timestamptz := date_trunc('month', ref_time at time zone 'UTC') at time zone 'UTC';
  month_end timestamptz := (date_trunc('month', ref_time at time zone 'UTC') + interval '1 month') at time zone 'UTC';
  month_key text := to_char(ref_time at time zone 'UTC', 'YYYY-MM');
  month_label text := trim(to_char(ref_time at time zone 'UTC', 'FMMonth YYYY'));
  year_start timestamptz := date_trunc('year', ref_time at time zone 'UTC') at time zone 'UTC';
  year_end timestamptz := (date_trunc('year', ref_time at time zone 'UTC') + interval '1 year') at time zone 'UTC';
  year_key text := to_char(ref_time at time zone 'UTC', 'YYYY');
  inserted_events integer := 0;
  awarded_achievements integer := 0;
  revoked_dates timestamptz[] := '{}'::timestamptz[];
  restored_dates timestamptz[] := '{}'::timestamptz[];
  inserted_dates timestamptz[] := '{}'::timestamptz[];
  affected_dates timestamptz[] := '{}'::timestamptz[];
  all_time_snapshot_id uuid;
  monthly_snapshot_id uuid;
  yearly_snapshot_id uuid;
  period_rec record;
  current_snapshot_id uuid;
  total_scored integer;
  total_public integer;
  ach_rec record;
  candidate_rec record;
  inserted_award_id uuid;
begin
  if p_trigger_source not in ('scheduled_cron', 'manual_admin') then
    raise exception 'Invalid trigger source' using errcode = '22023';
  end if;

  if not is_service then
    if not public.can_manage_recognition('leaderboard.manage') then
      raise exception 'Verified leadership permission with MFA is required to recalculate leaderboard scores'
        using errcode = '42501';
    end if;
    if p_trigger_source <> 'manual_admin' then
      p_trigger_source := 'manual_admin';
    end if;
  end if;

  -- Serialize recalculations cleanly so concurrent runs never violate unique published snapshot index
  perform pg_advisory_xact_lock(hashtext('recalculate_contribution_scores_and_snapshots'));

  -- Revoke points and badge eligibility on ALL non-revoked events (including daily-capped 0-point events)
  -- whose backing source was revoked, dismissed, cancelled, reverted, or deleted.
  with revoked as (
    update public.contribution_score_events cse
    set points_awarded = 0,
        cap_reason = 'source_revoked'
    where coalesce(cse.cap_reason, '') <> 'source_revoked'
      and (
        (
          cse.source_type = 'event_certificate'
          and not exists (
            select 1
            from public.certificates c
            where cse.source_ref = 'cert:' || c.id::text
              and c.status = 'issued'
          )
        )
        or (
          cse.source_type = 'merged_pr'
          and not exists (
            select 1
            from public.github_work_items wi
            join public.github_repositories gr
              on gr.github_repository_id = wi.github_repository_id
             and not gr.is_private
             and gr.removed_at is null
            where cse.source_ref = 'gh_pr:' || wi.github_item_id::text
              and wi.item_type = 'pull_request'
              and wi.is_merged = true
              and not wi.is_deleted
          )
        )
        or (
          cse.source_type = 'pr_review'
          and not exists (
            select 1
            from public.github_pr_reviews gpr
            join public.github_work_items wi
              on wi.github_item_id = gpr.github_item_id
             and not wi.is_deleted
            join public.github_repositories gr
              on gr.github_repository_id = wi.github_repository_id
             and not gr.is_private
             and gr.removed_at is null
            where cse.source_ref = 'gh_review:' || gpr.github_item_id::text || ':' || gpr.reviewer_login_lower
              and gpr.review_state in ('approved', 'changes_requested', 'commented')
              and gpr.reviewer_login_lower <> lower(coalesce(wi.author_login, ''))
          )
        )
        or (
          cse.source_type = 'event_attendance'
          and not exists (
            select 1
            from public.event_registrations er
            join public.events e
              on e.id = er.event_id
             and e.status <> 'cancelled'
            where cse.source_ref = 'event_att:' || er.id::text
              and er.status = 'attended'
              and er.user_id = cse.user_id
          )
        )
        or (
          cse.source_type = 'completed_project_task'
          and not exists (
            select 1
            from public.project_tasks pt
            where cse.source_ref = 'task:' || pt.id::text
              and pt.status = 'done'
              and (pt.assignee_id is null or pt.assignee_id = cse.user_id)
          )
        )
        or (
          cse.source_type = 'approved_contribution_request'
          and not exists (
            select 1
            from public.contribution_requests cr
            where cse.source_ref = 'contrib_req:' || cr.id::text
              and cr.status = 'approved'
              and cr.requester_id = cse.user_id
          )
        )
      )
    returning cse.occurred_at
  )
  select coalesce(array_agg(occurred_at), '{}'::timestamptz[])
  into revoked_dates
  from revoked;

  -- Restore previously revoked events whose backing source is valid again (e.g., attendance corrected
  -- from absent back to attended, or a reopened task completed again), preserving original owner
  -- and re-enforcing per-UTC-day category velocity caps.
  with restorable as (
    select
      cse.id,
      cse.user_id,
      cse.source_type,
      cse.source_ref,
      cse.points_base,
      cse.occurred_at,
      case cse.source_type
        when 'merged_pr' then 3
        when 'pr_review' then 5
        when 'approved_contribution_request' then 3
        when 'completed_project_task' then 4
        when 'event_attendance' then 2
        when 'event_certificate' then 2
        else 1
      end as daily_cap
    from public.contribution_score_events cse
    join public.profiles pr
      on pr.id = cse.user_id
     and pr.account_status = 'active'
    where cse.cap_reason = 'source_revoked'
      and (
        (
          cse.source_type = 'event_certificate'
          and exists (
            select 1
            from public.certificates c
            where cse.source_ref = 'cert:' || c.id::text
              and c.status = 'issued'
          )
        )
        or (
          cse.source_type = 'merged_pr'
          and exists (
            select 1
            from public.github_work_items wi
            join public.github_repositories gr
              on gr.github_repository_id = wi.github_repository_id
             and not gr.is_private
             and gr.removed_at is null
            where cse.source_ref = 'gh_pr:' || wi.github_item_id::text
              and wi.item_type = 'pull_request'
              and wi.is_merged = true
              and not wi.is_deleted
          )
        )
        or (
          cse.source_type = 'pr_review'
          and exists (
            select 1
            from public.github_pr_reviews gpr
            join public.github_work_items wi
              on wi.github_item_id = gpr.github_item_id
             and not wi.is_deleted
            join public.github_repositories gr
              on gr.github_repository_id = wi.github_repository_id
             and not gr.is_private
             and gr.removed_at is null
            where cse.source_ref = 'gh_review:' || gpr.github_item_id::text || ':' || gpr.reviewer_login_lower
              and gpr.review_state in ('approved', 'changes_requested', 'commented')
              and gpr.reviewer_login_lower <> lower(coalesce(wi.author_login, ''))
          )
        )
        or (
          cse.source_type = 'event_attendance'
          and exists (
            select 1
            from public.event_registrations er
            join public.events e
              on e.id = er.event_id
             and e.status <> 'cancelled'
            where cse.source_ref = 'event_att:' || er.id::text
              and er.status = 'attended'
              and er.user_id = cse.user_id
          )
        )
        or (
          cse.source_type = 'completed_project_task'
          and exists (
            select 1
            from public.project_tasks pt
            where cse.source_ref = 'task:' || pt.id::text
              and pt.status = 'done'
              and (pt.assignee_id is null or pt.assignee_id = cse.user_id)
          )
        )
        or (
          cse.source_type = 'approved_contribution_request'
          and exists (
            select 1
            from public.contribution_requests cr
            where cse.source_ref = 'contrib_req:' || cr.id::text
              and cr.status = 'approved'
              and cr.requester_id = cse.user_id
          )
        )
      )
  ),
  ranked_restorable as (
    select
      r.*,
      (
        select count(*)
        from public.contribution_score_events existing
        where existing.user_id = r.user_id
          and existing.source_type = r.source_type
          and existing.points_awarded > 0
          and date_trunc('day', existing.occurred_at at time zone 'UTC') =
              date_trunc('day', r.occurred_at at time zone 'UTC')
      ) + row_number() over (
        partition by r.user_id, r.source_type, date_trunc('day', r.occurred_at at time zone 'UTC')
        order by r.occurred_at asc, r.source_ref asc
      ) as day_ordinal
    from restorable r
  ),
  restored as (
    update public.contribution_score_events cse
    set points_awarded = case when rr.day_ordinal <= rr.daily_cap then rr.points_base else 0 end,
        cap_reason = case when rr.day_ordinal <= rr.daily_cap then null else 'daily_category_cap' end
    from ranked_restorable rr
    where cse.id = rr.id
    returning cse.occurred_at
  )
  select coalesce(array_agg(occurred_at), '{}'::timestamptz[])
  into restored_dates
  from restored;

  -- Ingest deduplicated verified activity events with per-UTC-day category velocity caps.
  -- Existing (source_type, source_ref) rows are NEVER overwritten or re-attributed across identity changes.
  with raw_candidates as (
    -- 1) Merged pull requests in synced, non-private, non-deleted club repositories
    select
      ga.user_id,
      'merged_pr'::text as source_type,
      'gh_pr:' || wi.github_item_id::text as source_ref,
      wi.title,
      wi.html_url as source_url,
      30::integer as points_base,
      coalesce(wi.merged_at, wi.updated_at) as occurred_at,
      jsonb_build_object(
        'github_repository_id', wi.github_repository_id,
        'item_number', wi.item_number,
        'author_login', wi.author_login
      ) as metadata,
      3::integer as daily_cap,
      (coalesce(wi.merged_at, wi.updated_at) >= ga.verified_at) as in_verified_window,
      ga.verified_at as account_verified_at
    from public.github_work_items wi
    join public.github_repositories gr
      on gr.github_repository_id = wi.github_repository_id
     and not gr.is_private
     and gr.removed_at is null
    join public.github_accounts ga
      on lower(ga.username) = lower(wi.author_login)
     and (
       ga.disconnected_at is null
       or coalesce(wi.merged_at, wi.updated_at) <= ga.disconnected_at
     )
     and (
       not exists (
         select 1
         from public.github_accounts prev
         where lower(prev.username) = lower(ga.username)
           and prev.user_id <> ga.user_id
           and prev.verified_at < ga.verified_at
       )
       or coalesce(wi.merged_at, wi.updated_at) >= ga.verified_at
     )
    join public.profiles pr
      on pr.id = ga.user_id
     and pr.account_status = 'active'
    where wi.item_type = 'pull_request'
      and wi.is_merged = true
      and not wi.is_deleted
      and wi.author_login is not null

    union all

    -- 2) Non-self pull request reviews sourced from durable github_pr_reviews history
    select
      ga.user_id,
      'pr_review'::text as source_type,
      'gh_review:' || gpr.github_item_id::text || ':' || gpr.reviewer_login_lower as source_ref,
      'Review on ' || wi.title as title,
      wi.html_url as source_url,
      12::integer as points_base,
      gpr.reviewed_at as occurred_at,
      jsonb_build_object(
        'github_repository_id', wi.github_repository_id,
        'item_number', wi.item_number,
        'review_state', gpr.review_state,
        'reviewer_login', gpr.reviewer_login
      ) as metadata,
      5::integer as daily_cap,
      (gpr.reviewed_at >= ga.verified_at) as in_verified_window,
      ga.verified_at as account_verified_at
    from public.github_pr_reviews gpr
    join public.github_work_items wi
      on wi.github_item_id = gpr.github_item_id
     and wi.item_type = 'pull_request'
     and not wi.is_deleted
    join public.github_repositories gr
      on gr.github_repository_id = wi.github_repository_id
     and not gr.is_private
     and gr.removed_at is null
    join public.github_accounts ga
      on lower(ga.username) = gpr.reviewer_login_lower
     and (
       ga.disconnected_at is null
       or gpr.reviewed_at <= ga.disconnected_at
     )
     and (
       not exists (
         select 1
         from public.github_accounts prev
         where lower(prev.username) = lower(ga.username)
           and prev.user_id <> ga.user_id
           and prev.verified_at < ga.verified_at
       )
       or gpr.reviewed_at >= ga.verified_at
     )
    join public.profiles pr
      on pr.id = ga.user_id
     and pr.account_status = 'active'
    where gpr.review_state in ('approved', 'changes_requested', 'commented')
      and gpr.reviewer_login_lower <> lower(coalesce(wi.author_login, ''))

    union all

    -- 3) Maintainer-approved contribution requests
    select
      cr.requester_id as user_id,
      'approved_contribution_request'::text as source_type,
      'contrib_req:' || cr.id::text as source_ref,
      cr.issue_title as title,
      cr.issue_url as source_url,
      15::integer as points_base,
      coalesce(cr.decided_at, cr.updated_at) as occurred_at,
      jsonb_build_object(
        'project_id', cr.project_id,
        'issue_number', cr.issue_number
      ) as metadata,
      3::integer as daily_cap,
      true as in_verified_window,
      coalesce(cr.decided_at, cr.updated_at) as account_verified_at
    from public.contribution_requests cr
    join public.profiles pr
      on pr.id = cr.requester_id
     and pr.account_status = 'active'
    where cr.status = 'approved'

    union all

    -- 4) Completed project tasks assigned to the contributor
    select
      pt.assignee_id as user_id,
      'completed_project_task'::text as source_type,
      'task:' || pt.id::text as source_ref,
      pt.title,
      null::text as source_url,
      10::integer as points_base,
      coalesce(pt.completed_at, pt.updated_at) as occurred_at,
      jsonb_build_object('project_id', pt.project_id, 'priority', pt.priority) as metadata,
      4::integer as daily_cap,
      true as in_verified_window,
      coalesce(pt.completed_at, pt.updated_at) as account_verified_at
    from public.project_tasks pt
    join public.profiles pr
      on pr.id = pt.assignee_id
     and pr.account_status = 'active'
    where pt.status = 'done'
      and pt.assignee_id is not null

    union all

    -- 5) Organizer-verified event attendance
    select
      er.user_id,
      'event_attendance'::text as source_type,
      'event_att:' || er.id::text as source_ref,
      e.title,
      null::text as source_url,
      8::integer as points_base,
      coalesce(er.updated_at, e.starts_at) as occurred_at,
      jsonb_build_object('event_id', e.id, 'event_slug', e.slug) as metadata,
      2::integer as daily_cap,
      true as in_verified_window,
      coalesce(er.updated_at, e.starts_at) as account_verified_at
    from public.event_registrations er
    join public.events e
      on e.id = er.event_id
     and e.status <> 'cancelled'
    join public.profiles pr
      on pr.id = er.user_id
     and pr.account_status = 'active'
    where er.status = 'attended'

    union all

    -- 6) Issued, non-revoked event certificates
    select
      c.user_id,
      'event_certificate'::text as source_type,
      'cert:' || c.id::text as source_ref,
      c.event_title as title,
      null::text as source_url,
      10::integer as points_base,
      c.issued_at as occurred_at,
      jsonb_build_object('certificate_number', c.certificate_number, 'event_id', c.event_id) as metadata,
      2::integer as daily_cap,
      true as in_verified_window,
      c.issued_at as account_verified_at
    from public.certificates c
    join public.profiles pr
      on pr.id = c.user_id
     and pr.account_status = 'active'
    where c.status = 'issued'
  ),
  -- Keep only events not already recorded (guarantees existing attributions never shift on identity change)
  deduped_new as (
    select distinct on (rc.source_type, rc.source_ref)
      rc.*
    from raw_candidates rc
    where not exists (
      select 1
      from public.contribution_score_events existing
      where existing.source_type = rc.source_type
        and existing.source_ref = rc.source_ref
    )
    order by rc.source_type, rc.source_ref, rc.in_verified_window desc, rc.account_verified_at asc, rc.user_id asc
  ),
  ranked_for_caps as (
    select
      dn.*,
      (
        select count(*)
        from public.contribution_score_events existing
        where existing.user_id = dn.user_id
          and existing.source_type = dn.source_type
          and existing.points_awarded > 0
          and date_trunc('day', existing.occurred_at at time zone 'UTC') =
              date_trunc('day', dn.occurred_at at time zone 'UTC')
      ) + row_number() over (
        partition by dn.user_id, dn.source_type, date_trunc('day', dn.occurred_at at time zone 'UTC')
        order by dn.occurred_at asc, dn.source_ref asc
      ) as day_ordinal
    from deduped_new dn
  ),
  inserted as (
    insert into public.contribution_score_events (
      user_id, source_type, source_ref, title, source_url,
      points_base, points_awarded, cap_reason, methodology_version, occurred_at, metadata
    )
    select
      r.user_id,
      r.source_type,
      r.source_ref,
      left(btrim(r.title), 500),
      r.source_url,
      r.points_base,
      case when r.day_ordinal <= r.daily_cap then r.points_base else 0 end,
      case when r.day_ordinal <= r.daily_cap then null else 'daily_category_cap' end,
      'v1',
      r.occurred_at,
      r.metadata
    from ranked_for_caps r
    on conflict (source_type, source_ref) do nothing
    returning id, occurred_at
  )
  select
    count(*)::integer,
    coalesce(array_agg(occurred_at), '{}'::timestamptz[])
  into inserted_events, inserted_dates
  from inserted;

  affected_dates :=
    coalesce(revoked_dates, '{}'::timestamptz[])
    || coalesce(restored_dates, '{}'::timestamptz[])
    || coalesce(inserted_dates, '{}'::timestamptz[]);

  -- Generate published snapshots for all_time, current monthly/yearly, AND any prior UTC months/years affected by late or revoked events
  for period_rec in
    with target_periods as (
      select 'all_time'::text as p_type, 'all-time'::text as p_key, 'All Time'::text as p_label, null::timestamptz as p_start, null::timestamptz as p_end
      union
      select 'monthly'::text, month_key, month_label, month_start, month_end
      union
      select 'yearly'::text, year_key, year_key, year_start, year_end
      union
      select distinct
        'monthly'::text as p_type,
        to_char(dt at time zone 'UTC', 'YYYY-MM') as p_key,
        trim(to_char(dt at time zone 'UTC', 'FMMonth YYYY')) as p_label,
        date_trunc('month', dt at time zone 'UTC') at time zone 'UTC' as p_start,
        (date_trunc('month', dt at time zone 'UTC') + interval '1 month') at time zone 'UTC' as p_end
      from unnest(affected_dates) as dt
      union
      select distinct
        'yearly'::text as p_type,
        to_char(dt at time zone 'UTC', 'YYYY') as p_key,
        to_char(dt at time zone 'UTC', 'YYYY') as p_label,
        date_trunc('year', dt at time zone 'UTC') at time zone 'UTC' as p_start,
        (date_trunc('year', dt at time zone 'UTC') + interval '1 year') at time zone 'UTC' as p_end
      from unnest(affected_dates) as dt
    )
    select * from target_periods
    order by p_type, p_key
  loop
    -- Preserve prior snapshot as superseded historical record
    update public.leaderboard_snapshots
    set status = 'superseded'
    where period_type = period_rec.p_type
      and period_key = period_rec.p_key
      and status = 'published';

    insert into public.leaderboard_snapshots (
      period_type, period_key, period_label, period_start, period_end,
      methodology_version, status, trigger_source, generated_by, generated_at
    ) values (
      period_rec.p_type,
      period_rec.p_key,
      period_rec.p_label,
      period_rec.p_start,
      period_rec.p_end,
      'v1',
      'published',
      p_trigger_source,
      actor_id,
      ref_time
    )
    returning id into current_snapshot_id;

    with aggregated as (
      select
        e.user_id,
        coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'Contributor') as display_name,
        pr.username,
        (
          pr.account_status = 'active'
          and pr.leaderboard_visible = true
          and pr.profile_visibility in ('public', 'members')
        ) as is_ranked,
        case
          when pr.account_status = 'active' and pr.leaderboard_visible = true and pr.profile_visibility = 'public'
            then 'public'
          when pr.account_status = 'active' and pr.leaderboard_visible = true and pr.profile_visibility = 'members'
            then 'members'
          else 'private'
        end as entry_visibility,
        coalesce(sum(e.points_awarded), 0)::integer as total_points,
        coalesce(sum(e.points_awarded) filter (where e.source_type = 'merged_pr'), 0)::integer as merged_pr_points,
        coalesce(sum(e.points_awarded) filter (where e.source_type = 'pr_review'), 0)::integer as pr_review_points,
        coalesce(sum(e.points_awarded) filter (where e.source_type = 'approved_contribution_request'), 0)::integer as contribution_request_points,
        coalesce(sum(e.points_awarded) filter (where e.source_type = 'completed_project_task'), 0)::integer as task_points,
        coalesce(sum(e.points_awarded) filter (where e.source_type in ('event_attendance', 'event_certificate')), 0)::integer as event_points,
        count(*) filter (where e.points_awarded > 0)::integer as verified_activity_count,
        jsonb_build_object(
          'merged_prs', count(*) filter (where e.source_type = 'merged_pr' and e.points_awarded > 0),
          'pr_reviews', count(*) filter (where e.source_type = 'pr_review' and e.points_awarded > 0),
          'approved_requests', count(*) filter (where e.source_type = 'approved_contribution_request' and e.points_awarded > 0),
          'completed_tasks', count(*) filter (where e.source_type = 'completed_project_task' and e.points_awarded > 0),
          'events_attended', count(*) filter (where e.source_type = 'event_attendance' and e.points_awarded > 0),
          'certificates', count(*) filter (where e.source_type = 'event_certificate' and e.points_awarded > 0)
        ) as breakdown,
        min(e.occurred_at) as first_activity_at
      from public.contribution_score_events e
      join public.profiles pr on pr.id = e.user_id
      where pr.account_status = 'active'
        and (period_rec.p_start is null or e.occurred_at >= period_rec.p_start)
        and (period_rec.p_end is null or e.occurred_at < period_rec.p_end)
      group by e.user_id, pr.display_name, pr.username, pr.account_status, pr.leaderboard_visible, pr.profile_visibility
      having coalesce(sum(e.points_awarded), 0) > 0
    ),
    ranked as (
      select
        a.*,
        case
          when a.is_ranked then dense_rank() over (
            partition by a.is_ranked
            order by a.total_points desc, a.verified_activity_count desc, a.first_activity_at asc
          )
          else null
        end as computed_rank
      from aggregated a
    )
    insert into public.leaderboard_snapshot_entries (
      snapshot_id, user_id, rank, is_publicly_ranked, entry_visibility,
      display_name_snapshot, username_snapshot,
      total_points, merged_pr_points, pr_review_points,
      contribution_request_points, task_points, event_points,
      verified_activity_count, breakdown
    )
    select
      current_snapshot_id,
      r.user_id,
      r.computed_rank,
      r.is_ranked,
      r.entry_visibility,
      left(r.display_name, 120),
      r.username,
      r.total_points,
      r.merged_pr_points,
      r.pr_review_points,
      r.contribution_request_points,
      r.task_points,
      r.event_points,
      r.verified_activity_count,
      r.breakdown
    from ranked r;

    select
      count(*)::integer,
      count(*) filter (where is_publicly_ranked and entry_visibility = 'public')::integer
    into total_scored, total_public
    from public.leaderboard_snapshot_entries
    where snapshot_id = current_snapshot_id;

    update public.leaderboard_snapshots
    set total_scored_contributors = coalesce(total_scored, 0),
        public_contributors = coalesce(total_public, 0)
    where id = current_snapshot_id;

    if period_rec.p_type = 'all_time' then
      all_time_snapshot_id := current_snapshot_id;
    elsif period_rec.p_type = 'monthly' and period_rec.p_key = month_key then
      monthly_snapshot_id := current_snapshot_id;
    elsif period_rec.p_type = 'yearly' and period_rec.p_key = year_key then
      yearly_snapshot_id := current_snapshot_id;
    end if;
  end loop;

  -- Evaluate automated achievement definitions idempotently
  -- Activity-count milestones count all non-revoked verified events (even daily-capped ones);
  -- score-point milestones sum verified awarded points.
  for ach_rec in
    select id, title, description, rule_key, rule_threshold, default_visibility
    from public.achievement_definitions
    where is_active = true
      and award_source = 'automated'
      and rule_key is not null
      and rule_threshold is not null
  loop
    for candidate_rec in
      select
        e.user_id,
        case
          when split_part(ach_rec.rule_key, ':', 1) = 'merged_pr_count'
            then count(*) filter (where e.source_type = 'merged_pr' and coalesce(e.cap_reason, '') <> 'source_revoked')
          when split_part(ach_rec.rule_key, ':', 1) = 'pr_review_count'
            then count(*) filter (where e.source_type = 'pr_review' and coalesce(e.cap_reason, '') <> 'source_revoked')
          when split_part(ach_rec.rule_key, ':', 1) = 'event_attendance_count'
            then count(*) filter (where e.source_type = 'event_attendance' and coalesce(e.cap_reason, '') <> 'source_revoked')
          when split_part(ach_rec.rule_key, ':', 1) = 'completed_task_count'
            then count(*) filter (where e.source_type = 'completed_project_task' and coalesce(e.cap_reason, '') <> 'source_revoked')
          when split_part(ach_rec.rule_key, ':', 1) = 'all_time_score_points'
            then coalesce(sum(e.points_awarded), 0)
          else 0
        end as metric_value,
        pr.profile_visibility
      from public.contribution_score_events e
      join public.profiles pr
        on pr.id = e.user_id
       and pr.account_status = 'active'
      group by e.user_id, pr.profile_visibility
    loop
      if candidate_rec.metric_value >= ach_rec.rule_threshold then
        inserted_award_id := null;
        insert into public.user_achievements (
          achievement_id,
          user_id,
          award_source,
          awarded_at,
          description,
          visibility,
          issuer_id,
          issuer_label,
          status,
          metadata
        ) values (
          ach_rec.id,
          candidate_rec.user_id,
          'automated',
          ref_time,
          ach_rec.description,
          case
            when candidate_rec.profile_visibility = 'private' then 'private'
            when candidate_rec.profile_visibility = 'members' and ach_rec.default_visibility = 'public' then 'members'
            else ach_rec.default_visibility
          end,
          null,
          'OSS Club Verification Engine',
          'active',
          jsonb_build_object(
            'rule_key', ach_rec.rule_key,
            'threshold', ach_rec.rule_threshold,
            'metric_value', candidate_rec.metric_value
          )
        )
        on conflict (achievement_id, user_id) do nothing
        returning id into inserted_award_id;

        if inserted_award_id is not null then
          awarded_achievements := awarded_achievements + 1;
          -- Send preference-aware in-app notification
          if not exists (
            select 1
            from public.notification_preferences np
            where np.user_id = candidate_rec.user_id
              and np.category = 'contributions'
              and np.in_app_enabled = false
          ) then
            insert into public.notifications (user_id, category, title, body, href)
            values (
              candidate_rec.user_id,
              'contributions',
              'Achievement unlocked: ' || ach_rec.title,
              ach_rec.description,
              '/dashboard/contributions'
            );
          end if;
        end if;
      end if;
    end loop;
  end loop;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'leaderboard.recalculated',
    'leaderboard_snapshot',
    all_time_snapshot_id::text,
    jsonb_build_object(
      'trigger_source', p_trigger_source,
      'inserted_events', inserted_events,
      'awarded_achievements', awarded_achievements,
      'all_time_snapshot_id', all_time_snapshot_id,
      'monthly_snapshot_id', monthly_snapshot_id,
      'yearly_snapshot_id', yearly_snapshot_id,
      'month_key', month_key,
      'year_key', year_key
    )
  );

  return jsonb_build_object(
    'inserted_events', inserted_events,
    'awarded_achievements', awarded_achievements,
    'all_time_snapshot_id', all_time_snapshot_id,
    'monthly_snapshot_id', monthly_snapshot_id,
    'yearly_snapshot_id', yearly_snapshot_id,
    'month_key', month_key,
    'year_key', year_key
  );
end;
$$;

revoke all on function public.recalculate_contribution_scores_and_snapshots(timestamptz, text) from public, anon;
grant execute on function public.recalculate_contribution_scores_and_snapshots(timestamptz, text) to authenticated, service_role;

-- 7. Admin RPC: Create or update achievement definition (AAL2 + achievements.manage)
create or replace function public.upsert_achievement_definition(
  p_definition_id uuid,
  p_slug text,
  p_title text,
  p_description text,
  p_category text,
  p_award_source text,
  p_criteria_summary text,
  p_rule_key text default null,
  p_rule_threshold integer default null,
  p_badge_icon text default 'award',
  p_badge_tone text default 'accent',
  p_default_visibility text default 'public',
  p_is_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  result_id uuid;
  normalized_slug text := lower(btrim(coalesce(p_slug, '')));
  normalized_title text := btrim(coalesce(p_title, ''));
  normalized_desc text := btrim(coalesce(p_description, ''));
  normalized_criteria text := btrim(coalesce(p_criteria_summary, ''));
  normalized_rule_key text := nullif(btrim(coalesce(p_rule_key, '')), '');
begin
  if not public.can_manage_recognition('achievements.manage') then
    raise exception 'Verified leadership permission with MFA is required to manage achievements'
      using errcode = '42501';
  end if;

  if p_definition_id is null then
    insert into public.achievement_definitions (
      slug, title, description, category, award_source, criteria_summary,
      rule_key, rule_threshold, badge_icon, badge_tone, default_visibility, is_active, created_by
    ) values (
      normalized_slug, normalized_title, normalized_desc, p_category, p_award_source, normalized_criteria,
      normalized_rule_key, p_rule_threshold, coalesce(p_badge_icon, 'award'),
      coalesce(p_badge_tone, 'accent'), coalesce(p_default_visibility, 'public'),
      coalesce(p_is_active, true), actor_id
    )
    returning id into result_id;
  else
    update public.achievement_definitions
    set slug = normalized_slug,
        title = normalized_title,
        description = normalized_desc,
        category = p_category,
        award_source = p_award_source,
        criteria_summary = normalized_criteria,
        rule_key = normalized_rule_key,
        rule_threshold = p_rule_threshold,
        badge_icon = coalesce(p_badge_icon, 'award'),
        badge_tone = coalesce(p_badge_tone, 'accent'),
        default_visibility = coalesce(p_default_visibility, 'public'),
        is_active = coalesce(p_is_active, true)
    where id = p_definition_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Achievement definition was not found' using errcode = '22023';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    case when p_definition_id is null then 'achievement_definition.created' else 'achievement_definition.updated' end,
    'achievement_definition',
    result_id::text,
    jsonb_build_object(
      'slug', normalized_slug,
      'award_source', p_award_source,
      'is_active', coalesce(p_is_active, true)
    )
  );

  return result_id;
end;
$$;

revoke all on function public.upsert_achievement_definition(uuid, text, text, text, text, text, text, text, integer, text, text, text, boolean) from public, anon;
grant execute on function public.upsert_achievement_definition(uuid, text, text, text, text, text, text, text, integer, text, text, text, boolean) to authenticated;

-- 8. Admin RPC: Award manual achievement (AAL2 + achievements.manage)
create or replace function public.award_manual_achievement(
  p_achievement_id uuid,
  p_target_user_id uuid,
  p_description text,
  p_evidence_url text default null,
  p_visibility text default 'public',
  p_awarded_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  def_row public.achievement_definitions%rowtype;
  target_profile public.profiles%rowtype;
  issuer_name text;
  effective_visibility text;
  award_id uuid;
  normalized_desc text := btrim(coalesce(p_description, ''));
  normalized_url text := nullif(btrim(coalesce(p_evidence_url, '')), '');
begin
  if not public.can_manage_recognition('achievements.manage') then
    raise exception 'Verified leadership permission with MFA is required to award achievements'
      using errcode = '42501';
  end if;

  select * into def_row
  from public.achievement_definitions
  where id = p_achievement_id
    and is_active = true;

  if not found then
    raise exception 'Active achievement definition not found' using errcode = '22023';
  end if;

  if def_row.award_source <> 'manual' then
    raise exception 'Automated achievements cannot be awarded manually' using errcode = '22023';
  end if;

  select * into target_profile
  from public.profiles
  where id = p_target_user_id
    and account_status = 'active';

  if not found then
    raise exception 'Active recipient profile not found' using errcode = '22023';
  end if;

  if p_visibility not in ('public', 'members', 'private') then
    raise exception 'Invalid achievement visibility' using errcode = '22023';
  end if;

  if char_length(normalized_desc) not between 3 and 1000 then
    raise exception 'Achievement note must be between 3 and 1,000 characters' using errcode = '22023';
  end if;

  if normalized_url is not null
     and normalized_url !~ '^https://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(:[0-9]{1,5})?(/[^[:space:]]*)?$' then
    raise exception 'Evidence URL must be a valid https:// URL' using errcode = '22023';
  end if;

  -- Never widen beyond the recipient's own profile visibility
  effective_visibility := case
    when target_profile.profile_visibility = 'private' then 'private'
    when target_profile.profile_visibility = 'members' and p_visibility = 'public' then 'members'
    else p_visibility
  end;

  select coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'OSS Club Leadership')
  into issuer_name
  from public.profiles pr
  where pr.id = actor_id;

  insert into public.user_achievements (
    achievement_id,
    user_id,
    award_source,
    awarded_at,
    description,
    evidence_url,
    visibility,
    issuer_id,
    issuer_label,
    status
  ) values (
    p_achievement_id,
    p_target_user_id,
    'manual',
    coalesce(p_awarded_at, now()),
    normalized_desc,
    normalized_url,
    effective_visibility,
    actor_id,
    left(coalesce(issuer_name, 'OSS Club Leadership'), 120),
    'active'
  )
  on conflict (achievement_id, user_id) do update set
    awarded_at = excluded.awarded_at,
    description = excluded.description,
    evidence_url = excluded.evidence_url,
    visibility = case
      when public.user_achievements.status = 'active' then public.user_achievements.visibility
      else excluded.visibility
    end,
    issuer_id = excluded.issuer_id,
    issuer_label = excluded.issuer_label,
    status = 'active',
    revoked_at = null,
    revoked_by = null,
    revocation_reason = null
  returning id into award_id;

  if not exists (
    select 1
    from public.notification_preferences np
    where np.user_id = p_target_user_id
      and np.category = 'contributions'
      and np.in_app_enabled = false
  ) then
    insert into public.notifications (user_id, category, title, body, href)
    values (
      p_target_user_id,
      'contributions',
      'Achievement awarded: ' || def_row.title,
      normalized_desc,
      '/dashboard/contributions'
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'user_achievement.awarded',
    'user_achievement',
    award_id::text,
    jsonb_build_object(
      'achievement_id', p_achievement_id,
      'recipient_user_id', p_target_user_id,
      'visibility', effective_visibility
    )
  );

  return award_id;
end;
$$;

revoke all on function public.award_manual_achievement(uuid, uuid, text, text, text, timestamptz) from public, anon;
grant execute on function public.award_manual_achievement(uuid, uuid, text, text, text, timestamptz) to authenticated;

-- 9. Admin RPC: Revoke user achievement with mandatory reason (AAL2 + achievements.manage)
create or replace function public.revoke_user_achievement(
  p_award_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_reason text := btrim(coalesce(p_reason, ''));
  award_row public.user_achievements%rowtype;
begin
  if not public.can_manage_recognition('achievements.manage') then
    raise exception 'Verified leadership permission with MFA is required to revoke achievements'
      using errcode = '42501';
  end if;

  if char_length(normalized_reason) not between 5 and 500 then
    raise exception 'Revocation reason must be between 5 and 500 characters' using errcode = '22023';
  end if;

  select * into award_row
  from public.user_achievements
  where id = p_award_id
  for update;

  if not found then
    raise exception 'Achievement award not found' using errcode = '22023';
  end if;

  update public.user_achievements
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = actor_id,
      revocation_reason = normalized_reason
  where id = p_award_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'user_achievement.revoked',
    'user_achievement',
    p_award_id::text,
    jsonb_build_object(
      'recipient_user_id', award_row.user_id,
      'reason', normalized_reason
    )
  );

  return p_award_id;
end;
$$;

revoke all on function public.revoke_user_achievement(uuid, text) from public, anon;
grant execute on function public.revoke_user_achievement(uuid, text) to authenticated;

-- 10. Recipient RPC: Control per-achievement visibility
create or replace function public.set_user_achievement_visibility(
  p_award_id uuid,
  p_visibility text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  updated_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_visibility not in ('public', 'members', 'private') then
    raise exception 'Invalid visibility setting' using errcode = '22023';
  end if;

  update public.user_achievements
  set visibility = p_visibility
  where id = p_award_id
    and user_id = actor_id
  returning id into updated_id;

  if updated_id is null then
    raise exception 'Achievement award not found' using errcode = '22023';
  end if;

  return updated_id;
end;
$$;

revoke all on function public.set_user_achievement_visibility(uuid, text) from public, anon;
grant execute on function public.set_user_achievement_visibility(uuid, text) to authenticated;

-- 11. Authenticated Member RPC: Exact lifetime contribution score summary across ALL events (never clipped by row limits)
create or replace function public.get_my_contribution_score_summary()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total_points', coalesce(sum(e.points_awarded), 0)::integer,
    'verified_events_count', count(*) filter (where e.points_awarded > 0)::integer,
    'total_events_count', count(*) filter (where coalesce(e.cap_reason, '') <> 'source_revoked')::integer
  )
  from public.contribution_score_events e
  where e.user_id = (select auth.uid());
$$;

revoke all on function public.get_my_contribution_score_summary() from public, anon;
grant execute on function public.get_my_contribution_score_summary() to authenticated;

-- 12. Viewer-scoped exact achievement award counts (enforces RLS via security invoker, no row cap)
create or replace function public.get_visible_achievement_award_counts()
returns table (
  achievement_id uuid,
  award_count integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    ua.achievement_id,
    count(*)::integer as award_count
  from public.user_achievements ua
  where ua.status = 'active'
  group by ua.achievement_id;
$$;

revoke all on function public.get_visible_achievement_award_counts() from public;
grant execute on function public.get_visible_achievement_award_counts() to anon, authenticated;
