-- Standardized Independent Verification Badges (GitHub Verified & OSS Club Member)
-- Issue #82 (PRD sections 3.1 and 9.5)
--
-- Guarantees:
--   1. GitHub Verified and OSS Club Member are strictly independent verification signals.
--   2. Active OSS Club Member status immediately turns off when membership transitions to
--      expired, suspended, revoked, pending, rejected, or withdrawn (or expires_at <= now()).
--   3. Public RPCs NEVER leak private membership states (suspended, revoked, expired, pending)
--      or internal moderation/membership reasons — all non-active, non-alumni states collapse
--      identically to 'none'.
--   4. External GitHub-verified contributors and alumni retain GitHub Verified independently.

-- =====================================================================
-- 1. Internal verification helpers (private SECURITY DEFINER)
-- =====================================================================
create or replace function public.internal_resolve_public_membership_badge(
  target_user_id uuid
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select
        case
          when m.status = 'active' and coalesce(m.expires_at, 'infinity'::timestamptz) > now()
            then 'member'
          when m.status = 'alumni'
            then 'alumni'
          else 'none'
        end
      from public.profiles p
      join public.memberships m on m.user_id = p.id
      where p.id = target_user_id
        and p.account_status = 'active'
      limit 1
    ),
    'none'
  );
$$;

revoke all on function public.internal_resolve_public_membership_badge(uuid)
  from public, anon, authenticated;

create or replace function public.internal_is_github_verified(
  target_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = target_user_id
      and p.account_status = 'active'
      and (
        p.github_verified_at is not null
        or exists (
          select 1
          from public.github_accounts ga
          where ga.user_id = p.id
            and ga.disconnected_at is null
            and ga.verified_at is not null
        )
      )
  );
$$;

revoke all on function public.internal_is_github_verified(uuid)
  from public, anon, authenticated;

-- =====================================================================
-- 2. Batch Public Verification Badges RPC
--    Safe for public & authenticated surfaces (leaderboard, community,
--    profiles, etc.) — never exposes private membership states or reasons.
-- =====================================================================
create or replace function public.get_public_verification_badges(
  p_user_ids uuid[]
)
returns table (
  user_id uuid,
  github_verified boolean,
  github_username text,
  membership_badge text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_uid uuid := (select auth.uid());
  caller_is_authenticated boolean := (auth.role() = 'authenticated' and caller_uid is not null);
  caller_is_active_member boolean := (caller_is_authenticated and public.is_active_member(caller_uid));
begin
  if p_user_ids is null or coalesce(array_length(p_user_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with target_ids as (
    select distinct id
    from unnest(p_user_ids) as t(id)
    where id is not null
    limit 200
  )
  select
    p.id as user_id,
    public.internal_is_github_verified(p.id) as github_verified,
    case
      when (
        p.id = caller_uid
        or (
          p.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(
            p.id,
            array['hide_profile', 'limit_to_members']::text[]
          )
        )
        or (
          caller_is_active_member
          and p.profile_visibility in ('public', 'members')
          and not public.has_active_profile_visibility_limit(
            p.id,
            array['hide_profile']::text[]
          )
        )
      )
        then gh.username
      else null
    end as github_username,
    public.internal_resolve_public_membership_badge(p.id) as membership_badge
  from target_ids ti
  join public.profiles p on p.id = ti.id
  left join lateral (
    select ga.username
    from public.github_accounts ga
    where ga.user_id = p.id
      and ga.disconnected_at is null
      and ga.verified_at is not null
    order by ga.verified_at desc
    limit 1
  ) gh on true
  where p.account_status = 'active';
end;
$$;

revoke all on function public.get_public_verification_badges(uuid[]) from public;
grant execute on function public.get_public_verification_badges(uuid[]) to anon, authenticated;

-- =====================================================================
-- 3. Public Project Contributors RPC (leads, maintainers, contributors)
--    Returns strictly public verification badges without leaking private
--    membership statuses or hidden/private profiles.
-- =====================================================================
create or replace function public.list_public_project_contributors(
  target_project_id uuid
)
returns table (
  user_id uuid,
  display_name text,
  username text,
  role text,
  github_verified boolean,
  github_username text,
  membership_badge text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    profile.id as user_id,
    profile.display_name,
    profile.username,
    project_member.role,
    public.internal_is_github_verified(profile.id) as github_verified,
    gh.username as github_username,
    public.internal_resolve_public_membership_badge(profile.id) as membership_badge
  from public.project_members as project_member
  join public.projects as project
    on project.id = project_member.project_id
  join public.profiles as profile
    on profile.id = project_member.user_id
  left join lateral (
    select ga.username
    from public.github_accounts ga
    where ga.user_id = profile.id
      and ga.disconnected_at is null
      and ga.verified_at is not null
    order by ga.verified_at desc
    limit 1
  ) gh on true
  where project_member.project_id = target_project_id
    and project.visibility = 'public'
    and project_member.status = 'active'
    and project_member.role in ('lead', 'maintainer', 'contributor')
    and profile.account_status = 'active'
    and profile.profile_visibility = 'public'
    and not public.has_active_profile_visibility_limit(
      profile.id,
      array['hide_profile', 'limit_to_members']::text[]
    )
    and nullif(btrim(profile.display_name), '') is not null
  order by
    case project_member.role
      when 'lead' then 0
      when 'maintainer' then 1
      else 2
    end,
    lower(profile.display_name),
    project_member.joined_at,
    project_member.user_id;
$$;

revoke all on function public.list_public_project_contributors(uuid) from public;
grant execute on function public.list_public_project_contributors(uuid) to anon, authenticated;

-- =====================================================================
-- 4. Align get_contributor_public_profile with strict active membership
--    (immediately removes active badge on expired/suspended/revoked)
-- =====================================================================
create or replace function public.get_contributor_public_profile(
  p_identifier text
)
returns table (
  id uuid,
  display_name text,
  username text,
  avatar_url text,
  bio text,
  linkedin_url text,
  portfolio_url text,
  skills text[],
  profile_visibility text,
  created_at timestamptz,
  github_username text,
  github_profile_url text,
  github_verified_at timestamptz,
  is_active_club_member boolean,
  designations jsonb,
  projects jsonb,
  certificates jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cleaned text := lower(btrim(coalesce(p_identifier, '')));
  parsed_uuid uuid;
  caller_uid uuid := (select auth.uid());
  caller_is_authenticated boolean := (auth.role() = 'authenticated' and caller_uid is not null);
  caller_is_active_member boolean := (caller_is_authenticated and public.is_active_member(caller_uid));
  pr public.profiles%rowtype;
  is_hidden boolean;
  is_member_limited boolean;
  effective_visibility text;
  bio_redacted boolean;
  links_redacted boolean;
  skills_redacted boolean;
  avatar_redacted boolean;
begin
  if cleaned = '' then
    return;
  end if;

  if cleaned ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    parsed_uuid := cleaned::uuid;
    select * into pr
    from public.profiles p
    where p.id = parsed_uuid;
  else
    select * into pr
    from public.profiles p
    where p.username is not null
      and lower(p.username) = cleaned;
  end if;

  if pr.id is null then
    return;
  end if;

  if pr.account_status <> 'active' or pr.profile_visibility = 'private' then
    return;
  end if;

  is_hidden := public.has_active_profile_visibility_limit(pr.id, array['hide_profile']::text[]);
  if is_hidden then
    return;
  end if;

  is_member_limited := public.has_active_profile_visibility_limit(pr.id, array['limit_to_members']::text[]);
  effective_visibility := case
    when pr.profile_visibility = 'public' and is_member_limited then 'members'
    else pr.profile_visibility
  end;

  if effective_visibility = 'members' and not caller_is_active_member then
    return;
  end if;

  bio_redacted := public.internal_is_profile_field_redacted(pr.id, 'bio');
  links_redacted := public.internal_is_profile_field_redacted(pr.id, 'links');
  skills_redacted := public.internal_is_profile_field_redacted(pr.id, 'skills');
  avatar_redacted := public.internal_is_profile_field_redacted(pr.id, 'avatar');

  return query
  select
    pr.id,
    pr.display_name,
    pr.username,
    case when avatar_redacted then null else pr.avatar_url end as avatar_url,
    case when bio_redacted then null else pr.bio end as bio,
    case when links_redacted then null else pr.linkedin_url end as linkedin_url,
    case when links_redacted then null else pr.portfolio_url end as portfolio_url,
    case when skills_redacted then '{}'::text[] else coalesce(pr.skills, '{}'::text[]) end as skills,
    effective_visibility as profile_visibility,
    pr.created_at,
    gh.username as github_username,
    gh.profile_url as github_profile_url,
    coalesce(gh.verified_at, pr.github_verified_at) as github_verified_at,
    (public.internal_resolve_public_membership_badge(pr.id) = 'member') as is_active_club_member,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'role_key', r.key,
          'role_name', r.name
        )
        order by r.id asc
      )
      from public.leadership_assignments la
      join public.roles r on r.id = la.role_id
      where la.user_id = pr.id
        and la.revoked_at is null
        and r.key <> 'member'
    ), '[]'::jsonb) as designations,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pj.id,
          'slug', pj.slug,
          'title', pj.title,
          'summary', pj.summary,
          'role', pm.role,
          'status', pj.status
        )
        order by
          case pm.role when 'lead' then 0 when 'maintainer' then 1 else 2 end,
          pj.title asc
      )
      from public.project_members pm
      join public.projects pj on pj.id = pm.project_id
      where pm.user_id = pr.id
        and pm.status = 'active'
        and pj.visibility = 'public'
    ), '[]'::jsonb) as projects,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'certificate_number', c.certificate_number,
          'event_title', c.event_title,
          'event_starts_at', c.event_starts_at,
          'issued_at', c.issued_at,
          'template_title', coalesce(c.template_snapshot->>'title', 'Certificate of Participation'),
          'issuer_name', coalesce(c.template_snapshot->>'issuer_name', 'Open Source Software Club')
        )
        order by c.issued_at desc
      )
      from public.certificates c
      where c.user_id = pr.id
        and c.status = 'issued'
    ), '[]'::jsonb) as certificates
  from (
    select ga.username, ga.profile_url, ga.verified_at
    from public.github_accounts ga
    where ga.user_id = pr.id
      and ga.disconnected_at is null
    order by ga.verified_at desc
    limit 1
  ) gh
  right join (select 1) as anchor on true;
end;
$$;

revoke all on function public.get_contributor_public_profile(text) from public;
grant execute on function public.get_contributor_public_profile(text) to anon, authenticated;

-- =====================================================================
-- 5. Align list_community_member_directory with strict active membership
-- =====================================================================
create or replace function public.list_community_member_directory(
  p_query text default null,
  p_skill text default null,
  p_badge text default 'all',
  p_limit integer default 24,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  display_name text,
  username text,
  bio text,
  avatar_url text,
  skills text[],
  effective_visibility text,
  is_oss_club_member boolean,
  is_alumni boolean,
  is_github_verified boolean,
  github_username text,
  leadership_role_name text,
  joined_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_is_active_member boolean := false;
  norm_query text := nullif(btrim(coalesce(p_query, ''), E' \t\r\n\f\v'), '');
  norm_skill text := nullif(btrim(coalesce(p_skill, ''), E' \t\r\n\f\v'), '');
  norm_badge text := lower(btrim(coalesce(p_badge, 'all'), E' \t\r\n\f\v'));
  escaped_query text;
  safe_limit integer := least(50, greatest(1, coalesce(p_limit, 24)));
  safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if norm_badge not in ('all', 'oss_member', 'alumni', 'github_verified') then
    raise exception 'Invalid member directory badge filter' using errcode = '22023';
  end if;

  if norm_query is not null and char_length(norm_query) > 100 then
    norm_query := left(norm_query, 100);
  end if;

  if norm_query is not null then
    escaped_query := '%' || replace(replace(replace(norm_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if norm_skill is not null and char_length(norm_skill) > 60 then
    norm_skill := left(norm_skill, 60);
  end if;

  viewer_is_active_member :=
    public.internal_is_verified_active_viewer()
    and public.is_active_member((select auth.uid()));

  return query
  with eligible_profiles as (
    select
      p.id as user_id,
      coalesce(nullif(btrim(p.display_name), ''), p.username, 'Contributor') as display_name,
      p.username,
      case
        when public.internal_is_profile_field_redacted(p.id, 'bio') then null
        else nullif(btrim(coalesce(p.bio, '')), '')
      end as bio,
      case
        when public.internal_is_profile_field_redacted(p.id, 'avatar') then null
        else p.avatar_url
      end as avatar_url,
      case
        when public.internal_is_profile_field_redacted(p.id, 'skills') then '{}'::text[]
        else coalesce(p.skills, '{}'::text[])
      end as skills,
      case
        when p.profile_visibility = 'public'
          and public.has_active_profile_visibility_limit(p.id, array['limit_to_members']::text[])
          then 'members'
        else p.profile_visibility
      end as effective_visibility,
      (public.internal_resolve_public_membership_badge(p.id) = 'member') as is_oss_club_member,
      (public.internal_resolve_public_membership_badge(p.id) = 'alumni') as is_alumni,
      public.internal_is_github_verified(p.id) as is_github_verified,
      gh.username as github_username,
      lr.role_name as leadership_role_name,
      p.created_at as joined_at
    from public.profiles p
    left join public.github_accounts gh
      on gh.user_id = p.id
      and gh.disconnected_at is null
    left join lateral (
      select r.name as role_name
      from public.leadership_assignments la
      join public.roles r on r.id = la.role_id
      where la.user_id = p.id
        and la.revoked_at is null
        and r.key <> 'member'
      order by la.assigned_at desc
      limit 1
    ) lr on true
    where p.account_status = 'active'
      and p.profile_visibility in ('public', 'members')
      and not public.has_active_profile_visibility_limit(
        p.id,
        array['hide_profile', 'suppress_directory']::text[]
      )
      and (
        (
          p.profile_visibility = 'public'
          and not public.has_active_profile_visibility_limit(
            p.id,
            array['limit_to_members']::text[]
          )
        )
        or (
          viewer_is_active_member
          and p.profile_visibility in ('public', 'members')
        )
      )
  ),
  filtered as (
    select ep.*
    from eligible_profiles ep
    where (
      norm_badge = 'all'
      or (norm_badge = 'oss_member' and ep.is_oss_club_member)
      or (norm_badge = 'alumni' and ep.is_alumni)
      or (norm_badge = 'github_verified' and ep.is_github_verified)
    )
    and (
      norm_skill is null
      or exists (
        select 1
        from unnest(ep.skills) as s(val)
        where lower(btrim(s.val)) = lower(norm_skill)
      )
    )
    and (
      escaped_query is null
      or ep.display_name ilike escaped_query escape '\'
      or coalesce(ep.username, '') ilike escaped_query escape '\'
      or coalesce(ep.bio, '') ilike escaped_query escape '\'
      or coalesce(ep.github_username, '') ilike escaped_query escape '\'
      or exists (
        select 1
        from unnest(ep.skills) as s(val)
        where s.val ilike escaped_query escape '\'
      )
    )
  )
  select
    f.user_id,
    f.display_name,
    f.username,
    f.bio,
    f.avatar_url,
    f.skills,
    f.effective_visibility,
    f.is_oss_club_member,
    f.is_alumni,
    f.is_github_verified,
    f.github_username,
    f.leadership_role_name,
    f.joined_at,
    count(*) over () as total_count
  from filtered f
  order by
    (f.leadership_role_name is not null) desc,
    f.is_oss_club_member desc,
    f.is_github_verified desc,
    lower(f.display_name) asc,
    f.user_id asc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_community_member_directory(text, text, text, integer, integer) from public;
grant execute on function public.list_community_member_directory(text, text, text, integer, integer) to anon, authenticated;
