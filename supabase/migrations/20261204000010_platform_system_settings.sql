-- Issue #77: Build President-only platform settings console and system_settings store
-- PRD sections 2.1 (C), 4.2, 5.3, 12.3, 13.4, and 21.1.

-- =====================================================================
-- 1. Core tables: system_settings & immutable system_settings_history
-- =====================================================================
create table public.system_settings (
  key text primary key
    check (key in (
      'community.edit_window_policy',
      'scoring.weights',
      'scoring.daily_caps',
      'security.adaptive_captcha',
      'operations.public_registration',
      'operations.maintenance_notice'
    )),
  category text not null
    check (category in ('community', 'scoring', 'security', 'operations')),
  value jsonb not null,
  description text not null check (char_length(btrim(description)) between 1 and 500),
  is_public boolean not null default false,
  version integer not null default 1 check (version >= 1),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index system_settings_category_idx
  on public.system_settings (category, key);

create trigger system_settings_set_updated_at
before update on public.system_settings
for each row execute function public.set_updated_at();

create table public.system_settings_history (
  id uuid primary key default gen_random_uuid(),
  setting_key text not null references public.system_settings(key) on delete cascade,
  previous_value jsonb not null,
  new_value jsonb not null,
  previous_version integer not null check (previous_version >= 1),
  new_version integer not null check (new_version > previous_version),
  change_reason text not null
    check (char_length(btrim(change_reason)) between 5 and 500),
  changed_by uuid not null references auth.users(id) on delete restrict,
  changed_at timestamptz not null default now()
);

create index system_settings_history_key_changed_idx
  on public.system_settings_history (setting_key, changed_at desc, id desc);
create index system_settings_history_changed_idx
  on public.system_settings_history (changed_at desc, id desc);

-- =====================================================================
-- 2. Strict President-only + AAL2 MFA authorization & validation helpers
-- =====================================================================
create or replace function public.can_manage_platform_settings()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    and public.has_permission('settings.manage')
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and exists (
      select 1
      from public.profiles pr
      where pr.id = (select auth.uid())
        and pr.account_status = 'active'
    )
    and exists (
      select 1
      from public.leadership_assignments la
      join public.roles r on r.id = la.role_id
      where la.user_id = (select auth.uid())
        and r.key = 'president'
        and la.revoked_at is null
    );
$$;

revoke all on function public.can_manage_platform_settings() from public, anon;
grant execute on function public.can_manage_platform_settings() to authenticated;

-- Internal-only helper for SECURITY DEFINER DB functions and service_role
create or replace function public.internal_get_system_setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.value
  from public.system_settings s
  where s.key = p_key;
$$;

revoke all on function public.internal_get_system_setting(text) from public, anon, authenticated;
grant execute on function public.internal_get_system_setting(text) to service_role;

-- Internal validator returning canonical normalized JSONB or raising 22023
create or replace function public.validate_platform_setting_value(
  p_key text,
  p_value jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  keys_found text[];
  expected_scoring_keys text[] := array[
    'approved_contribution_request',
    'completed_project_task',
    'event_attendance',
    'event_certificate',
    'merged_pr',
    'pr_review'
  ];
  k text;
  raw_elem jsonb;
  num_val numeric;
  int_val integer;
  bool_val boolean;
  str_val text;
  url_val text;
  sev_val text;
  mode_val text;
  threshold_val integer;
  window_val integer;
  normalized jsonb := '{}'::jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then
    raise exception 'Setting value must be a JSON object' using errcode = '22023';
  end if;

  select coalesce(array_agg(obj_key order by obj_key), '{}'::text[])
  into keys_found
  from jsonb_object_keys(p_value) as obj_key;

  if p_key = 'community.edit_window_policy' then
    if keys_found <> array['apply_as_cap', 'default_minutes'] then
      raise exception 'community.edit_window_policy requires exact keys: default_minutes, apply_as_cap'
        using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'default_minutes') <> 'number' then
      raise exception 'default_minutes must be an integer' using errcode = '22023';
    end if;
    num_val := (p_value ->> 'default_minutes')::numeric;
    if num_val <> trunc(num_val) or num_val < 5 or num_val > 10080 then
      raise exception 'default_minutes must be an integer between 5 and 10080'
        using errcode = '22023';
    end if;
    int_val := num_val::integer;

    if jsonb_typeof(p_value -> 'apply_as_cap') <> 'boolean' then
      raise exception 'apply_as_cap must be a boolean' using errcode = '22023';
    end if;
    bool_val := (p_value ->> 'apply_as_cap')::boolean;

    return jsonb_build_object(
      'default_minutes', int_val,
      'apply_as_cap', bool_val
    );

  elsif p_key = 'scoring.weights' then
    if keys_found <> expected_scoring_keys then
      raise exception 'scoring.weights requires exact verified activity keys (raw commits are prohibited)'
        using errcode = '22023';
    end if;

    foreach k in array expected_scoring_keys loop
      raw_elem := p_value -> k;
      if jsonb_typeof(raw_elem) <> 'number' then
        raise exception 'Weight for % must be an integer between 1 and 100', k
          using errcode = '22023';
      end if;
      num_val := (p_value ->> k)::numeric;
      if num_val <> trunc(num_val) or num_val < 1 or num_val > 100 then
        raise exception 'Weight for % must be an integer between 1 and 100', k
          using errcode = '22023';
      end if;
      normalized := normalized || jsonb_build_object(k, num_val::integer);
    end loop;

    return normalized;

  elsif p_key = 'scoring.daily_caps' then
    if keys_found <> expected_scoring_keys then
      raise exception 'scoring.daily_caps requires exact verified activity keys'
        using errcode = '22023';
    end if;

    foreach k in array expected_scoring_keys loop
      raw_elem := p_value -> k;
      if jsonb_typeof(raw_elem) <> 'number' then
        raise exception 'Daily cap for % must be an integer between 1 and 50', k
          using errcode = '22023';
      end if;
      num_val := (p_value ->> k)::numeric;
      if num_val <> trunc(num_val) or num_val < 1 or num_val > 50 then
        raise exception 'Daily cap for % must be an integer between 1 and 50', k
          using errcode = '22023';
      end if;
      normalized := normalized || jsonb_build_object(k, num_val::integer);
    end loop;

    return normalized;

  elsif p_key = 'security.adaptive_captcha' then
    if keys_found <> array['failure_threshold', 'mode', 'window_minutes'] then
      raise exception 'security.adaptive_captcha requires exact keys: mode, failure_threshold, window_minutes'
        using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'mode') <> 'string' then
      raise exception 'mode must be a string' using errcode = '22023';
    end if;
    mode_val := lower(btrim(p_value ->> 'mode'));
    if mode_val not in ('always', 'adaptive', 'disabled') then
      raise exception 'mode must be always, adaptive, or disabled' using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'failure_threshold') <> 'number' then
      raise exception 'failure_threshold must be an integer between 1 and 20'
        using errcode = '22023';
    end if;
    num_val := (p_value ->> 'failure_threshold')::numeric;
    if num_val <> trunc(num_val) or num_val < 1 or num_val > 20 then
      raise exception 'failure_threshold must be an integer between 1 and 20'
        using errcode = '22023';
    end if;
    threshold_val := num_val::integer;

    if jsonb_typeof(p_value -> 'window_minutes') <> 'number' then
      raise exception 'window_minutes must be an integer between 1 and 120'
        using errcode = '22023';
    end if;
    num_val := (p_value ->> 'window_minutes')::numeric;
    if num_val <> trunc(num_val) or num_val < 1 or num_val > 120 then
      raise exception 'window_minutes must be an integer between 1 and 120'
        using errcode = '22023';
    end if;
    window_val := num_val::integer;

    return jsonb_build_object(
      'mode', mode_val,
      'failure_threshold', threshold_val,
      'window_minutes', window_val
    );

  elsif p_key = 'operations.public_registration' then
    if keys_found <> array['disabled_message', 'enabled'] then
      raise exception 'operations.public_registration requires exact keys: enabled, disabled_message'
        using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'enabled') <> 'boolean' then
      raise exception 'enabled must be a boolean' using errcode = '22023';
    end if;
    bool_val := (p_value ->> 'enabled')::boolean;

    if jsonb_typeof(p_value -> 'disabled_message') <> 'string' then
      raise exception 'disabled_message must be a string' using errcode = '22023';
    end if;
    str_val := btrim(p_value ->> 'disabled_message', E' \t\r\n\f\v');
    if char_length(str_val) not between 1 and 300 then
      raise exception 'disabled_message must be between 1 and 300 characters'
        using errcode = '22023';
    end if;

    return jsonb_build_object(
      'enabled', bool_val,
      'disabled_message', str_val
    );

  elsif p_key = 'operations.maintenance_notice' then
    if keys_found <> array['enabled', 'link_url', 'message', 'severity'] then
      raise exception 'operations.maintenance_notice requires exact keys: enabled, severity, message, link_url'
        using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'enabled') <> 'boolean' then
      raise exception 'enabled must be a boolean' using errcode = '22023';
    end if;
    bool_val := (p_value ->> 'enabled')::boolean;

    if jsonb_typeof(p_value -> 'severity') <> 'string' then
      raise exception 'severity must be info or warning' using errcode = '22023';
    end if;
    sev_val := lower(btrim(p_value ->> 'severity', E' \t\r\n\f\v'));
    if sev_val not in ('info', 'warning') then
      raise exception 'severity must be info or warning' using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'message') <> 'string' then
      raise exception 'message must be a string' using errcode = '22023';
    end if;
    str_val := btrim(p_value ->> 'message', E' \t\r\n\f\v');
    if char_length(str_val) > 300 then
      raise exception 'message must be 300 characters or fewer' using errcode = '22023';
    end if;
    if bool_val and char_length(str_val) = 0 then
      raise exception 'message is required when maintenance notice is enabled'
        using errcode = '22023';
    end if;

    if jsonb_typeof(p_value -> 'link_url') = 'null' then
      url_val := null;
    elsif jsonb_typeof(p_value -> 'link_url') = 'string' then
      url_val := nullif(btrim(p_value ->> 'link_url', E' \t\r\n\f\v'), '');
      if url_val is not null then
        if char_length(url_val) > 500
          or not (
            url_val ~ '^https://[^[:space:]/]+(/[^[:space:]]*)?$'
            or url_val ~ '^/([^/[:space:]][^[:space:]]*)?$'
          ) then
          raise exception 'link_url must be a valid https:// URL or relative / path'
            using errcode = '22023';
        end if;
      end if;
    else
      raise exception 'link_url must be a string or null' using errcode = '22023';
    end if;

    return jsonb_build_object(
      'enabled', bool_val,
      'severity', sev_val,
      'message', str_val,
      'link_url', url_val
    );
  end if;

  raise exception 'Unknown platform setting key: %', coalesce(p_key, '<null>')
    using errcode = '22023';
end;
$$;

revoke all on function public.validate_platform_setting_value(text, jsonb) from public, anon, authenticated;

-- Enforce schema validation on every insert/update (including service_role)
create or replace function public.enforce_system_setting_validation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.value := public.validate_platform_setting_value(new.key, new.value);
  return new;
end;
$$;

create trigger system_settings_validate_value
before insert or update of key, value on public.system_settings
for each row execute function public.enforce_system_setting_validation();

-- Keep system_settings_history strictly append-only (immutable audit trail)
create or replace function public.prevent_system_settings_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'system_settings_history records are immutable' using errcode = '42501';
end;
$$;

create trigger system_settings_history_immutable
before update or delete on public.system_settings_history
for each row execute function public.prevent_system_settings_history_mutation();

-- =====================================================================
-- 3. Seed default PRD settings (aligned 100% with current defaults)
-- =====================================================================
insert into public.system_settings (key, category, value, description, is_public, version)
values
  (
    'community.edit_window_policy',
    'community',
    jsonb_build_object('default_minutes', 30, 'apply_as_cap', false),
    'Default editing window (minutes) for new community channels and optional global ceiling across all channels.',
    true,
    1
  ),
  (
    'scoring.weights',
    'scoring',
    jsonb_build_object(
      'merged_pr', 30,
      'pr_review', 12,
      'approved_contribution_request', 15,
      'completed_project_task', 10,
      'event_attendance', 8,
      'event_certificate', 10
    ),
    'Base points awarded per verified contribution category (raw commit counts are never scored).',
    true,
    1
  ),
  (
    'scoring.daily_caps',
    'scoring',
    jsonb_build_object(
      'merged_pr', 3,
      'pr_review', 5,
      'approved_contribution_request', 3,
      'completed_project_task', 4,
      'event_attendance', 2,
      'event_certificate', 2
    ),
    'Maximum scored events per UTC day for each contribution category to prevent score manipulation.',
    true,
    1
  ),
  (
    'security.adaptive_captcha',
    'security',
    jsonb_build_object('mode', 'always', 'failure_threshold', 3, 'window_minutes', 15),
    'Adaptive Cloudflare Turnstile risk policy for public authentication and abuse-sensitive endpoints.',
    false,
    1
  ),
  (
    'operations.public_registration',
    'operations',
    jsonb_build_object(
      'enabled', true,
      'disabled_message', 'Public account registration is temporarily paused by club administrators.'
    ),
    'Controls whether new public account registrations are currently accepted.',
    true,
    1
  ),
  (
    'operations.maintenance_notice',
    'operations',
    jsonb_build_object(
      'enabled', false,
      'severity', 'info',
      'message', '',
      'link_url', null
    ),
    'Optional site-wide maintenance or operational status banner displayed to visitors and members.',
    true,
    1
  )
on conflict (key) do nothing;

-- =====================================================================
-- 4. Row Level Security & table grants
-- =====================================================================
alter table public.system_settings enable row level security;
alter table public.system_settings_history enable row level security;

create policy system_settings_president_read
on public.system_settings for select to authenticated
using (public.can_manage_platform_settings());

create policy system_settings_history_president_read
on public.system_settings_history for select to authenticated
using (public.can_manage_platform_settings());

revoke all on public.system_settings from anon, authenticated, service_role;
grant select on public.system_settings to authenticated, service_role;

revoke all on public.system_settings_history from anon, authenticated, service_role;
grant select on public.system_settings_history to authenticated, service_role;

-- =====================================================================
-- 5. Read & Write RPCs
-- =====================================================================

-- Public non-sensitive settings allowlist (NEVER exposes security.* internal rows)
create or replace function public.get_public_platform_settings()
returns table (
  key text,
  category text,
  value jsonb,
  version integer,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.key, s.category, s.value, s.version, s.updated_at
  from public.system_settings s
  where s.is_public = true
  order by s.category, s.key;
$$;

revoke all on function public.get_public_platform_settings() from public;
grant execute on function public.get_public_platform_settings() to anon, authenticated, service_role;

-- President-only full settings listing (AAL2 MFA enforced)
create or replace function public.list_platform_settings()
returns table (
  key text,
  category text,
  value jsonb,
  description text,
  is_public boolean,
  version integer,
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_platform_settings() then
    raise exception 'President authority with settings.manage permission and MFA is required'
      using errcode = '42501';
  end if;

  return query
  select
    s.key,
    s.category,
    s.value,
    s.description,
    s.is_public,
    s.version,
    s.updated_by,
    coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'System default') as updated_by_name,
    s.updated_at
  from public.system_settings s
  left join public.profiles pr on pr.id = s.updated_by
  order by s.category, s.key;
end;
$$;

revoke all on function public.list_platform_settings() from public, anon;
grant execute on function public.list_platform_settings() to authenticated;

-- President-only audited history listing (AAL2 MFA enforced, paginated)
create or replace function public.list_platform_setting_history(
  p_setting_key text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  setting_key text,
  previous_value jsonb,
  new_value jsonb,
  previous_version integer,
  new_version integer,
  change_reason text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.can_manage_platform_settings() then
    raise exception 'President authority with settings.manage permission and MFA is required'
      using errcode = '42501';
  end if;

  return query
  select
    h.id,
    h.setting_key,
    h.previous_value,
    h.new_value,
    h.previous_version,
    h.new_version,
    h.change_reason,
    h.changed_by,
    coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(pr.username), ''), 'President') as changed_by_name,
    h.changed_at,
    count(*) over () as total_count
  from public.system_settings_history h
  left join public.profiles pr on pr.id = h.changed_by
  where p_setting_key is null or h.setting_key = p_setting_key
  order by h.changed_at desc, h.id desc
  limit safe_limit
  offset safe_offset;
end;
$$;

revoke all on function public.list_platform_setting_history(text, integer, integer) from public, anon;
grant execute on function public.list_platform_setting_history(text, integer, integer) to authenticated;

-- President-only atomic setting mutation with validation, optimistic concurrency, history, and audit log
create or replace function public.update_platform_setting(
  p_key text,
  p_value jsonb,
  p_expected_version integer,
  p_change_reason text
)
returns table (
  key text,
  value jsonb,
  version integer,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  existing_row public.system_settings%rowtype;
  normalized_value jsonb;
  normalized_reason text := btrim(coalesce(p_change_reason, ''));
  updated_row public.system_settings%rowtype;
begin
  if not public.can_manage_platform_settings() then
    raise exception 'President authority with settings.manage permission and MFA is required'
      using errcode = '42501';
  end if;

  if char_length(normalized_reason) not between 5 and 500 then
    raise exception 'A change reason between 5 and 500 characters is required'
      using errcode = '22023';
  end if;

  select * into existing_row
  from public.system_settings s
  where s.key = p_key
  for update;

  if not found then
    raise exception 'Unknown platform setting key: %', coalesce(p_key, '<null>')
      using errcode = '22023';
  end if;

  if p_expected_version is null then
    raise exception 'expected_version is required to prevent concurrent overwrites'
      using errcode = '22023';
  end if;

  if existing_row.version <> p_expected_version then
    raise exception 'Setting "%" was modified by another session (expected version %, current version %). Reload and retry.',
      p_key, p_expected_version, existing_row.version
      using errcode = '40001';
  end if;

  normalized_value := public.validate_platform_setting_value(p_key, p_value);

  if existing_row.value = normalized_value then
    raise exception 'Setting value is unchanged' using errcode = '22023';
  end if;

  update public.system_settings s
  set value = normalized_value,
      version = s.version + 1,
      updated_by = actor_id
  where s.key = p_key
  returning * into updated_row;

  insert into public.system_settings_history (
    setting_key,
    previous_value,
    new_value,
    previous_version,
    new_version,
    change_reason,
    changed_by
  ) values (
    updated_row.key,
    existing_row.value,
    updated_row.value,
    existing_row.version,
    updated_row.version,
    normalized_reason,
    actor_id
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'platform_setting.updated',
    'system_setting',
    updated_row.key,
    jsonb_build_object(
      'category', updated_row.category,
      'is_public', updated_row.is_public,
      'previous_version', existing_row.version,
      'new_version', updated_row.version,
      'change_reason', normalized_reason,
      'previous_value', case when updated_row.is_public then existing_row.value else null end,
      'new_value', case when updated_row.is_public then updated_row.value else null end
    )
  );

  return query
  select updated_row.key, updated_row.value, updated_row.version, updated_row.updated_at;
end;
$$;

revoke all on function public.update_platform_setting(text, jsonb, integer, text) from public, anon;
grant execute on function public.update_platform_setting(text, jsonb, integer, text) to authenticated;

-- =====================================================================
-- 6. Wire live DB consumers: Community edit window policy (PRD 12.3)
-- =====================================================================
create or replace function public.upsert_community_channel(
  p_channel_id uuid,
  p_slug text,
  p_title text,
  p_description text,
  p_visibility text,
  p_channel_kind text,
  p_edit_window_minutes integer,
  p_is_locked boolean,
  p_is_archived boolean,
  p_display_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_slug text := lower(btrim(coalesce(p_slug, '')));
  normalized_title text := btrim(coalesce(p_title, ''));
  policy_json jsonb := public.internal_get_system_setting('community.edit_window_policy');
  default_edit_window integer := coalesce(nullif((policy_json ->> 'default_minutes')::integer, 0), 30);
  resolved_edit_window integer := coalesce(p_edit_window_minutes, default_edit_window);
  result_id uuid;
begin
  if not public.can_moderate_community_mfa() then
    raise exception 'Verified community moderation permission with MFA is required'
      using errcode = '42501';
  end if;

  if normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(normalized_slug) > 60 then
    raise exception 'Channel slug must be lowercase alphanumeric with hyphens' using errcode = '22023';
  end if;
  if normalized_slug in ('appeals', 'new', 'admin') then
    raise exception 'That channel slug is reserved' using errcode = '22023';
  end if;
  if char_length(normalized_title) not between 1 and 80 then
    raise exception 'Channel title must be between 1 and 80 characters' using errcode = '22023';
  end if;
  if p_visibility not in ('public', 'registered', 'members') then
    raise exception 'Invalid channel visibility' using errcode = '22023';
  end if;
  if p_channel_kind not in ('discussion', 'qa') then
    raise exception 'Invalid channel kind' using errcode = '22023';
  end if;
  if resolved_edit_window not between 5 and 10080 then
    raise exception 'Edit window must be between 5 and 10,080 minutes' using errcode = '22023';
  end if;

  if p_channel_id is null then
    insert into public.community_channels (
      slug, title, description, visibility, channel_kind,
      edit_window_minutes, is_locked, is_archived, display_order, created_by
    ) values (
      normalized_slug,
      normalized_title,
      left(btrim(coalesce(p_description, '')), 500),
      p_visibility,
      p_channel_kind,
      resolved_edit_window,
      coalesce(p_is_locked, false),
      coalesce(p_is_archived, false),
      greatest(coalesce(p_display_order, 0), 0),
      actor_id
    )
    returning id into result_id;
  else
    update public.community_channels
    set slug = normalized_slug,
        title = normalized_title,
        description = left(btrim(coalesce(p_description, '')), 500),
        visibility = p_visibility,
        channel_kind = p_channel_kind,
        edit_window_minutes = resolved_edit_window,
        is_locked = coalesce(p_is_locked, false),
        is_archived = coalesce(p_is_archived, false),
        display_order = greatest(coalesce(p_display_order, 0), 0)
    where id = p_channel_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Community channel not found' using errcode = '22023';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    case when p_channel_id is null then 'community_channel.created' else 'community_channel.updated' end,
    'community_channel',
    result_id::text,
    jsonb_build_object(
      'slug', normalized_slug,
      'visibility', p_visibility,
      'channel_kind', p_channel_kind,
      'edit_window_minutes', resolved_edit_window,
      'is_locked', coalesce(p_is_locked, false),
      'is_archived', coalesce(p_is_archived, false)
    )
  );

  return result_id;
end;
$$;

revoke all on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) from public, anon;
grant execute on function public.upsert_community_channel(uuid, text, text, text, text, text, integer, boolean, boolean, integer) to authenticated;

create or replace function public.edit_community_post(
  p_post_id uuid,
  p_title text,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  post_row public.community_posts%rowtype;
  ch public.community_channels%rowtype;
  policy_json jsonb := public.internal_get_system_setting('community.edit_window_policy');
  policy_default integer := coalesce(nullif((policy_json ->> 'default_minutes')::integer, 0), 30);
  policy_cap boolean := coalesce((policy_json ->> 'apply_as_cap')::boolean, false);
  effective_window integer;
  normalized_title text := btrim(coalesce(p_title, ''));
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to edit posts' using errcode = '42501';
  end if;

  select * into post_row
  from public.community_posts
  where id = p_post_id
  for update;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Post not found or unavailable' using errcode = '22023';
  end if;

  if post_row.author_id is distinct from actor_id then
    raise exception 'Only the post author can edit this post' using errcode = '42501';
  end if;

  if not public.can_post_in_community_channel(post_row.channel_id) then
    raise exception 'Your posting access in this channel is currently restricted' using errcode = '42501';
  end if;

  if post_row.is_locked then
    raise exception 'Locked threads cannot be edited' using errcode = '22023';
  end if;

  select * into ch from public.community_channels where id = post_row.channel_id;
  effective_window := case
    when policy_cap then least(ch.edit_window_minutes, policy_default)
    else ch.edit_window_minutes
  end;

  if now() > post_row.created_at + make_interval(mins => effective_window) then
    raise exception 'The % minute editing window for this channel has expired', effective_window
      using errcode = '42501';
  end if;

  if char_length(normalized_title) not between 3 and 160 then
    raise exception 'Post title must be between 3 and 160 characters' using errcode = '22023';
  end if;
  if char_length(normalized_body) not between 1 and 15000 then
    raise exception 'Post body must be between 1 and 15,000 characters' using errcode = '22023';
  end if;

  insert into public.community_edit_history (
    target_type, target_id, post_id, editor_id, previous_title, previous_body_markdown
  ) values (
    'post', post_row.id, post_row.id, actor_id, post_row.title, post_row.body_markdown
  );

  update public.community_posts
  set title = normalized_title,
      body_markdown = normalized_body,
      edited_at = now()
  where id = post_row.id;

  perform public.notify_community_mentions(
    'post',
    post_row.id,
    post_row.id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in an updated post "' || normalized_title || '" in ' || ch.title || '.',
    normalized_body
  );

  return post_row.id;
end;
$$;

revoke all on function public.edit_community_post(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.edit_community_post(uuid, text, text, uuid[]) to authenticated;

create or replace function public.edit_community_comment(
  p_comment_id uuid,
  p_body_markdown text,
  p_mentions uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  comment_row public.community_comments%rowtype;
  post_row public.community_posts%rowtype;
  ch public.community_channels%rowtype;
  policy_json jsonb := public.internal_get_system_setting('community.edit_window_policy');
  policy_default integer := coalesce(nullif((policy_json ->> 'default_minutes')::integer, 0), 30);
  policy_cap boolean := coalesce((policy_json ->> 'apply_as_cap')::boolean, false);
  effective_window integer;
  normalized_body text := btrim(coalesce(p_body_markdown, ''));
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to edit comments' using errcode = '42501';
  end if;

  -- Lock post first, then comment (canonical lock order)
  select p.* into post_row
  from public.community_posts p
  join public.community_comments cm on cm.post_id = p.id
  where cm.id = p_comment_id
  for update of p;

  if not found or post_row.moderation_status <> 'visible' then
    raise exception 'Comment thread not found or unavailable' using errcode = '22023';
  end if;

  select * into comment_row
  from public.community_comments
  where id = p_comment_id
  for update;

  if not found or comment_row.moderation_status <> 'visible' then
    raise exception 'Comment not found or unavailable' using errcode = '22023';
  end if;

  if comment_row.author_id is distinct from actor_id then
    raise exception 'Only the comment author can edit this comment' using errcode = '42501';
  end if;

  if post_row.is_locked then
    raise exception 'Comments in locked threads cannot be edited' using errcode = '22023';
  end if;

  if not public.can_post_in_community_channel(post_row.channel_id) then
    raise exception 'Your posting access in this channel is currently restricted' using errcode = '42501';
  end if;

  select * into ch from public.community_channels where id = post_row.channel_id;
  effective_window := case
    when policy_cap then least(ch.edit_window_minutes, policy_default)
    else ch.edit_window_minutes
  end;

  if now() > comment_row.created_at + make_interval(mins => effective_window) then
    raise exception 'The % minute editing window for this channel has expired', effective_window
      using errcode = '42501';
  end if;

  if char_length(normalized_body) not between 1 and 8000 then
    raise exception 'Comment must be between 1 and 8,000 characters' using errcode = '22023';
  end if;

  insert into public.community_edit_history (
    target_type, target_id, post_id, editor_id, previous_title, previous_body_markdown
  ) values (
    'comment', comment_row.id, post_row.id, actor_id, null, comment_row.body_markdown
  );

  update public.community_comments
  set body_markdown = normalized_body,
      edited_at = now()
  where id = comment_row.id;

  perform public.notify_community_mentions(
    'comment',
    comment_row.id,
    post_row.id,
    ch.slug,
    ch.visibility,
    actor_id,
    p_mentions,
    'You were mentioned in an edited reply on "' || post_row.title || '".',
    normalized_body
  );

  return comment_row.id;
end;
$$;

revoke all on function public.edit_community_comment(uuid, text, uuid[]) from public, anon;
grant execute on function public.edit_community_comment(uuid, text, uuid[]) to authenticated;

-- =====================================================================
-- 7. Wire live DB consumer: Contribution scoring weights & daily caps (PRD 13.4)
-- =====================================================================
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
  weights_json jsonb;
  caps_json jsonb;
  w_merged_pr integer;
  w_pr_review integer;
  w_contrib_req integer;
  w_task integer;
  w_event_att integer;
  w_event_cert integer;
  c_merged_pr integer;
  c_pr_review integer;
  c_contrib_req integer;
  c_task integer;
  c_event_att integer;
  c_event_cert integer;
  inserted_events integer := 0;
  awarded_achievements integer := 0;
  revoked_dates timestamptz[] := '{}'::timestamptz[];
  restored_dates timestamptz[] := '{}'::timestamptz[];
  inserted_dates timestamptz[] := '{}'::timestamptz[];
  reweighted_dates timestamptz[] := '{}'::timestamptz[];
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

  -- Read scoring settings AFTER acquiring the lock so updates committed while waiting are applied
  weights_json := coalesce(public.internal_get_system_setting('scoring.weights'), '{}'::jsonb);
  caps_json := coalesce(public.internal_get_system_setting('scoring.daily_caps'), '{}'::jsonb);
  w_merged_pr := coalesce(nullif((weights_json ->> 'merged_pr')::integer, 0), 30);
  w_pr_review := coalesce(nullif((weights_json ->> 'pr_review')::integer, 0), 12);
  w_contrib_req := coalesce(nullif((weights_json ->> 'approved_contribution_request')::integer, 0), 15);
  w_task := coalesce(nullif((weights_json ->> 'completed_project_task')::integer, 0), 10);
  w_event_att := coalesce(nullif((weights_json ->> 'event_attendance')::integer, 0), 8);
  w_event_cert := coalesce(nullif((weights_json ->> 'event_certificate')::integer, 0), 10);
  c_merged_pr := coalesce(nullif((caps_json ->> 'merged_pr')::integer, 0), 3);
  c_pr_review := coalesce(nullif((caps_json ->> 'pr_review')::integer, 0), 5);
  c_contrib_req := coalesce(nullif((caps_json ->> 'approved_contribution_request')::integer, 0), 3);
  c_task := coalesce(nullif((caps_json ->> 'completed_project_task')::integer, 0), 4);
  c_event_att := coalesce(nullif((caps_json ->> 'event_attendance')::integer, 0), 2);
  c_event_cert := coalesce(nullif((caps_json ->> 'event_certificate')::integer, 0), 2);

  -- Revoke points and badge eligibility on ALL non-revoked events whose backing source was invalidated.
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

  -- Restore previously revoked events whose backing source is valid again, using active daily caps.
  with restorable as (
    select
      cse.id,
      cse.user_id,
      cse.source_type,
      cse.source_ref,
      cse.points_base,
      cse.occurred_at,
      case cse.source_type
        when 'merged_pr' then c_merged_pr
        when 'pr_review' then c_pr_review
        when 'approved_contribution_request' then c_contrib_req
        when 'completed_project_task' then c_task
        when 'event_attendance' then c_event_att
        when 'event_certificate' then c_event_cert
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

  -- Ingest deduplicated verified activity events using active platform scoring weights & daily caps.
  with raw_candidates as (
    -- 1) Merged pull requests in synced, non-private, non-deleted club repositories
    select
      ga.user_id,
      'merged_pr'::text as source_type,
      'gh_pr:' || wi.github_item_id::text as source_ref,
      wi.title,
      wi.html_url as source_url,
      w_merged_pr as points_base,
      coalesce(wi.merged_at, wi.updated_at) as occurred_at,
      jsonb_build_object(
        'github_repository_id', wi.github_repository_id,
        'item_number', wi.item_number,
        'author_login', wi.author_login
      ) as metadata,
      c_merged_pr as daily_cap,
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
      w_pr_review as points_base,
      gpr.reviewed_at as occurred_at,
      jsonb_build_object(
        'github_repository_id', wi.github_repository_id,
        'item_number', wi.item_number,
        'review_state', gpr.review_state,
        'reviewer_login', gpr.reviewer_login
      ) as metadata,
      c_pr_review as daily_cap,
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
      w_contrib_req as points_base,
      coalesce(cr.decided_at, cr.updated_at) as occurred_at,
      jsonb_build_object(
        'project_id', cr.project_id,
        'issue_number', cr.issue_number
      ) as metadata,
      c_contrib_req as daily_cap,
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
      w_task as points_base,
      coalesce(pt.completed_at, pt.updated_at) as occurred_at,
      jsonb_build_object('project_id', pt.project_id, 'priority', pt.priority) as metadata,
      c_task as daily_cap,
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
      w_event_att as points_base,
      coalesce(er.updated_at, e.starts_at) as occurred_at,
      jsonb_build_object('event_id', e.id, 'event_slug', e.slug) as metadata,
      c_event_att as daily_cap,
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
      w_event_cert as points_base,
      c.issued_at as occurred_at,
      jsonb_build_object('certificate_number', c.certificate_number, 'event_id', c.event_id) as metadata,
      c_event_cert as daily_cap,
      true as in_verified_window,
      c.issued_at as account_verified_at
    from public.certificates c
    join public.profiles pr
      on pr.id = c.user_id
     and pr.account_status = 'active'
    where c.status = 'issued'
  ),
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

  -- Re-apply active scoring.weights and scoring.daily_caps across ALL non-revoked events so
  -- newly published snapshots stay 100% consistent with the displayed methodology while
  -- previously superseded historical snapshots remain immutable.
  with active_events as (
    select
      cse.id,
      cse.occurred_at,
      cse.points_base as current_base,
      cse.points_awarded as current_awarded,
      cse.cap_reason as current_cap_reason,
      case cse.source_type
        when 'merged_pr' then w_merged_pr
        when 'pr_review' then w_pr_review
        when 'approved_contribution_request' then w_contrib_req
        when 'completed_project_task' then w_task
        when 'event_attendance' then w_event_att
        when 'event_certificate' then w_event_cert
        else cse.points_base
      end as target_base,
      case cse.source_type
        when 'merged_pr' then c_merged_pr
        when 'pr_review' then c_pr_review
        when 'approved_contribution_request' then c_contrib_req
        when 'completed_project_task' then c_task
        when 'event_attendance' then c_event_att
        when 'event_certificate' then c_event_cert
        else 1
      end as target_daily_cap,
      row_number() over (
        partition by cse.user_id, cse.source_type, date_trunc('day', cse.occurred_at at time zone 'UTC')
        order by cse.occurred_at asc, cse.source_ref asc
      ) as day_ordinal
    from public.contribution_score_events cse
    where coalesce(cse.cap_reason, '') <> 'source_revoked'
  ),
  desired as (
    select
      ae.id,
      ae.occurred_at,
      ae.target_base,
      case when ae.day_ordinal <= ae.target_daily_cap then ae.target_base else 0 end as target_awarded,
      case when ae.day_ordinal <= ae.target_daily_cap then null else 'daily_category_cap' end as target_cap_reason
    from active_events ae
    where ae.current_base is distinct from ae.target_base
      or ae.current_awarded is distinct from (case when ae.day_ordinal <= ae.target_daily_cap then ae.target_base else 0 end)
      or ae.current_cap_reason is distinct from (case when ae.day_ordinal <= ae.target_daily_cap then null else 'daily_category_cap' end)
  ),
  reweighted as (
    update public.contribution_score_events cse
    set points_base = d.target_base,
        points_awarded = d.target_awarded,
        cap_reason = d.target_cap_reason
    from desired d
    where cse.id = d.id
    returning cse.occurred_at
  )
  select coalesce(array_agg(occurred_at), '{}'::timestamptz[])
  into reweighted_dates
  from reweighted;

  affected_dates :=
    coalesce(revoked_dates, '{}'::timestamptz[])
    || coalesce(restored_dates, '{}'::timestamptz[])
    || coalesce(inserted_dates, '{}'::timestamptz[])
    || coalesce(reweighted_dates, '{}'::timestamptz[]);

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

-- =====================================================================
-- 8. Database-level enforcement of public registration pause & audit allowlist
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  initial_name text;
  reg_policy jsonb;
begin
  reg_policy := public.internal_get_system_setting('operations.public_registration');
  if coalesce((reg_policy ->> 'enabled')::boolean, true) = false then
    raise exception '%', coalesce(
      nullif(btrim(reg_policy ->> 'disabled_message'), ''),
      'Public account registration is temporarily paused by club administrators.'
    ) using errcode = '42501';
  end if;

  initial_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, display_name)
  values (new.id, initial_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.record_auth_audit_event(
  p_action text,
  p_target_type text default 'auth',
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := coalesce((select auth.uid()), p_actor_id);
  safe_action text := btrim(coalesce(p_action, ''));
  safe_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
begin
  if safe_action not in (
    'auth.login',
    'auth.login_failed',
    'auth.register',
    'auth.register.blocked_by_platform_setting',
    'auth.logout',
    'auth.logout_all',
    'auth.password_reset_requested',
    'auth.password_updated',
    'auth.email_change_requested',
    'auth.verification_resent',
    'identity.linked',
    'identity.disconnected',
    'identity.github_replaced',
    'mfa.enrolled',
    'mfa.verified',
    'mfa.unenrolled',
    'account.deletion_requested',
    'account.deletion_completed',
    'account.deletion_cancelled',
    'privacy.data_exported',
    'privacy.correction_requested',
    'privacy.correction_reviewed',
    'privacy.retention_policy_updated',
    'privacy.retention_job_executed'
  ) then
    raise exception 'Unsupported audit action' using errcode = '22023';
  end if;

  if octet_length(safe_metadata::text) > 4096 then
    safe_metadata := jsonb_build_object('truncated', true);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    safe_action,
    left(coalesce(btrim(p_target_type), 'auth'), 60),
    left(nullif(btrim(coalesce(p_target_id, '')), ''), 120),
    safe_metadata
  );
end;
$$;

revoke execute on function public.record_auth_audit_event(text, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.record_auth_audit_event(text, text, text, jsonb, uuid) to service_role;
