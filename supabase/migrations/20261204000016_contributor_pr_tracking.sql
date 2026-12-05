-- Contributor Pull-Request Review Status & Recognition Tracking
-- Issue #83 (PRD sections 10 and 10.1)
--
-- Features:
--   1. Authenticated-only RPC `list_my_contributor_pull_requests(p_limit, p_status, p_include_private)`
--      returning the signed-in contributor's verified GitHub pull requests across authorized
--      repositories/projects (including both primary and additional `project_repositories`),
--      with derived PR review status:
--        open | in_review | changes_requested | approved | merged | closed
--      computed across ALL current non-self reviewer decisions so outstanding change requests
--      are never masked by another reviewer's comment or approval, plus latest reviewer details,
--      explicitly referenced linked issue assignment request (when applicable),
--      and contribution recognition eligibility / scored points linkage.
--   2. Strict authorization & private-project visibility isolation:
--      - Revoked from anon; requires verified email and active account.
--      - Private repositories (in either `github_repositories` or `project_repositories`) and
--        members-only projects are NEVER returned unless `p_include_private = true` AND the
--        caller is an active project member or has `projects.manage` permission.
--      - Respects `github_accounts` verified ownership window so reassigned handles never
--        leak another contributor's PRs.

create or replace function public.list_my_contributor_pull_requests(
  p_limit integer default 50,
  p_status text default 'all',
  p_include_private boolean default true
)
returns table (
  github_item_id bigint,
  item_number integer,
  title text,
  html_url text,
  repository_full_name text,
  is_private_repository boolean,
  project_id uuid,
  project_slug text,
  project_title text,
  pr_status text,
  is_draft boolean,
  author_login text,
  latest_review_state text,
  latest_reviewer_login text,
  latest_reviewed_at timestamptz,
  review_count integer,
  created_at timestamptz,
  updated_at timestamptz,
  merged_at timestamptz,
  closed_at timestamptz,
  linked_request_id uuid,
  linked_issue_number integer,
  linked_issue_title text,
  linked_issue_url text,
  linked_request_status text,
  recognition_counted boolean,
  recognition_points integer,
  recognition_cap_reason text,
  recognition_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_uid uuid := (select auth.uid());
  norm_status text := lower(btrim(coalesce(p_status, 'all')));
  safe_limit integer := least(100, greatest(1, coalesce(p_limit, 50)));
  caller_can_manage_projects boolean := false;
  caller_is_verified_active boolean := false;
begin
  if norm_status not in (
    'all',
    'open',
    'in_review',
    'changes_requested',
    'approved',
    'merged',
    'closed'
  ) then
    raise exception 'Invalid pull request status filter' using errcode = '22023';
  end if;

  if auth.role() is distinct from 'authenticated' or caller_uid is null then
    return;
  end if;

  select exists (
    select 1
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.id = caller_uid
      and u.email_confirmed_at is not null
      and p.account_status = 'active'
  )
  into caller_is_verified_active;

  if not caller_is_verified_active then
    return;
  end if;

  caller_can_manage_projects := public.has_permission('projects.manage');

  return query
  with repo_projects as (
    select
      gr.github_repository_id,
      gr.full_name as repository_full_name,
      (gr.is_private or coalesce(pr_repo.is_private, false)) as is_private_repository,
      p.id as project_id,
      p.slug as project_slug,
      p.title as project_title,
      p.visibility as project_visibility
    from public.github_repositories gr
    left join public.project_repositories pr_repo
      on pr_repo.github_repository_id = gr.github_repository_id
     and pr_repo.is_active
    join public.projects p
      on p.id = coalesce(
        pr_repo.project_id,
        (
          select p_primary.id
          from public.projects p_primary
          where p_primary.github_repository_id = gr.github_repository_id
          limit 1
        )
      )
    where gr.removed_at is null
  ),
  authored_prs as (
    select
      wi.github_item_id,
      wi.github_repository_id,
      wi.item_number,
      wi.title,
      wi.html_url,
      rp.repository_full_name,
      rp.is_private_repository,
      rp.project_id,
      rp.project_slug,
      rp.project_title,
      wi.state,
      coalesce(wi.is_draft, false) as is_draft,
      wi.is_merged,
      wi.author_login,
      wi.review_state as work_item_review_state,
      wi.reviewer_login as work_item_reviewer_login,
      wi.reviewed_at as work_item_reviewed_at,
      wi.created_at,
      wi.updated_at,
      wi.merged_at,
      wi.closed_at
    from public.github_work_items wi
    join repo_projects rp
      on rp.github_repository_id = wi.github_repository_id
    where wi.item_type = 'pull_request'
      and not wi.is_deleted
      and wi.author_login is not null
      -- Ownership check: caller must hold a verified GitHub account matching author_login
      -- over the relevant PR timestamp window (protects against handle reassignment).
      and exists (
        select 1
        from public.github_accounts ga
        where ga.user_id = caller_uid
          and ga.verified_at is not null
          and lower(ga.username) = lower(wi.author_login)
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
      )
      -- Project & repository visibility authorization
      and (
        (
          not rp.is_private_repository
          and rp.project_visibility = 'public'
        )
        or (
          coalesce(p_include_private, true)
          and (
            (not rp.is_private_repository and rp.project_visibility = 'registered')
            or caller_can_manage_projects
            or exists (
              select 1
              from public.project_members pm
              where pm.project_id = rp.project_id
                and pm.user_id = caller_uid
                and pm.status = 'active'
            )
          )
        )
      )
  ),
  enriched_prs as (
    select
      ap.*,
      rev.latest_review_state,
      rev.latest_reviewer_login,
      rev.latest_reviewed_at,
      rev.review_count,
      case
        when ap.is_merged then 'merged'
        when ap.state = 'closed' then 'closed'
        -- Derive overall status from ALL current non-self reviewer decisions so an
        -- outstanding changes_requested decision is never masked by another reviewer's
        -- later comment or approval.
        when rev.has_changes_requested
          or (rev.review_count = 0 and ap.work_item_review_state = 'changes_requested')
          then 'changes_requested'
        when rev.has_approval
          or (rev.review_count = 0 and ap.work_item_review_state = 'approved')
          then 'approved'
        when rev.review_count > 0
          or ap.work_item_review_state in ('commented', 'pending')
          then 'in_review'
        else 'open'
      end as computed_pr_status,
      req.id as linked_request_id,
      req.issue_number as linked_issue_number,
      req.issue_title as linked_issue_title,
      req.issue_url as linked_issue_url,
      req.status as linked_request_status,
      cse.points_awarded as score_points_awarded,
      cse.cap_reason as score_cap_reason
    from authored_prs ap
    left join lateral (
      select
        (
          select gpr_latest.review_state
          from public.github_pr_reviews gpr_latest
          where gpr_latest.github_item_id = ap.github_item_id
            and gpr_latest.reviewer_login_lower <> lower(ap.author_login)
          order by gpr_latest.reviewed_at desc, gpr_latest.recorded_at desc
          limit 1
        ) as latest_review_state,
        (
          select gpr_latest.reviewer_login
          from public.github_pr_reviews gpr_latest
          where gpr_latest.github_item_id = ap.github_item_id
            and gpr_latest.reviewer_login_lower <> lower(ap.author_login)
          order by gpr_latest.reviewed_at desc, gpr_latest.recorded_at desc
          limit 1
        ) as latest_reviewer_login,
        (
          select gpr_latest.reviewed_at
          from public.github_pr_reviews gpr_latest
          where gpr_latest.github_item_id = ap.github_item_id
            and gpr_latest.reviewer_login_lower <> lower(ap.author_login)
          order by gpr_latest.reviewed_at desc, gpr_latest.recorded_at desc
          limit 1
        ) as latest_reviewed_at,
        (
          select count(*)::integer
          from public.github_pr_reviews gpr_cnt
          where gpr_cnt.github_item_id = ap.github_item_id
            and gpr_cnt.reviewer_login_lower <> lower(ap.author_login)
        ) as review_count,
        exists (
          select 1
          from public.github_pr_reviews gpr_cr
          where gpr_cr.github_item_id = ap.github_item_id
            and gpr_cr.reviewer_login_lower <> lower(ap.author_login)
            and gpr_cr.review_state = 'changes_requested'
        ) as has_changes_requested,
        exists (
          select 1
          from public.github_pr_reviews gpr_ap
          where gpr_ap.github_item_id = ap.github_item_id
            and gpr_ap.reviewer_login_lower <> lower(ap.author_login)
            and gpr_ap.review_state = 'approved'
        ) as has_approval
    ) rev on true
    left join lateral (
      select
        cr.id,
        cr.issue_number,
        cr.issue_title,
        cr.issue_url,
        cr.status
      from public.contribution_requests cr
      where cr.requester_id = caller_uid
        and cr.project_id = ap.project_id
        and lower(cr.repository_full_name) = lower(ap.repository_full_name)
        and cr.status in ('approved', 'under_review', 'submitted')
        -- Require an explicit #issue_number reference in the PR title so unrelated
        -- PRs on the same repository are never falsely linked to an active request.
        and ap.title ~ ('(^|[^0-9])#' || cr.issue_number::text || '([^0-9]|$)')
      order by
        (cr.status = 'approved') desc,
        cr.updated_at desc
      limit 1
    ) req on true
    left join public.contribution_score_events cse
      on cse.user_id = caller_uid
     and cse.source_type = 'merged_pr'
     and cse.source_ref = 'gh_pr:' || ap.github_item_id::text
  )
  select
    ep.github_item_id,
    ep.item_number,
    ep.title,
    ep.html_url,
    ep.repository_full_name,
    ep.is_private_repository,
    ep.project_id,
    ep.project_slug,
    ep.project_title,
    ep.computed_pr_status as pr_status,
    ep.is_draft,
    ep.author_login,
    coalesce(ep.latest_review_state, ep.work_item_review_state) as latest_review_state,
    coalesce(ep.latest_reviewer_login, ep.work_item_reviewer_login) as latest_reviewer_login,
    coalesce(ep.latest_reviewed_at, ep.work_item_reviewed_at) as latest_reviewed_at,
    greatest(
      ep.review_count,
      case when ep.work_item_review_state is not null then 1 else 0 end
    )::integer as review_count,
    ep.created_at,
    ep.updated_at,
    ep.merged_at,
    ep.closed_at,
    ep.linked_request_id,
    ep.linked_issue_number,
    ep.linked_issue_title,
    ep.linked_issue_url,
    ep.linked_request_status,
    (
      ep.is_merged
      and coalesce(ep.score_points_awarded, 0) > 0
      and coalesce(ep.score_cap_reason, '') <> 'source_revoked'
    ) as recognition_counted,
    case
      when ep.is_merged and coalesce(ep.score_cap_reason, '') <> 'source_revoked'
        then coalesce(ep.score_points_awarded, 0)
      else 0
    end as recognition_points,
    ep.score_cap_reason as recognition_cap_reason,
    case
      when not ep.is_merged then 'not_merged'
      when ep.is_private_repository then 'private_repo_ineligible'
      when coalesce(ep.score_cap_reason, '') = 'source_revoked' then 'not_merged'
      when coalesce(ep.score_points_awarded, 0) > 0 then 'counted'
      when ep.score_cap_reason = 'daily_category_cap' then 'capped'
      else 'pending_recalculation'
    end as recognition_status
  from enriched_prs ep
  where norm_status = 'all' or ep.computed_pr_status = norm_status
  order by
    case ep.computed_pr_status
      when 'changes_requested' then 0
      when 'in_review' then 1
      when 'approved' then 2
      when 'open' then 3
      when 'merged' then 4
      else 5
    end asc,
    ep.updated_at desc,
    ep.github_item_id desc
  limit safe_limit;
end;
$$;

revoke all on function public.list_my_contributor_pull_requests(integer, text, boolean) from public, anon;
grant execute on function public.list_my_contributor_pull_requests(integer, text, boolean) to authenticated;
