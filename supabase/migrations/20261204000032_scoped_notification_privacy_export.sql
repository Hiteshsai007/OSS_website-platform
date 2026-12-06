-- The previous SECURITY DEFINER export predates notification permission scopes
-- and bypasses RLS. Keep its existing account, MFA, audit and export behavior,
-- but make it internal and replace the notifications portion before returning.
-- No client may call the unfiltered legacy function directly.
alter function public.export_my_personal_data() rename to export_my_personal_data_unscoped_internal;
revoke all on function public.export_my_personal_data_unscoped_internal() from public, anon, authenticated, service_role;

create function public.export_my_personal_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (select auth.uid());
  result jsonb;
  visible_notifications jsonb;
  outreach jsonb;
begin
  -- The internal function performs the existing authentication, verified
  -- account, MFA and audit checks. Never return its unfiltered notifications.
  result := public.export_my_personal_data_unscoped_internal();

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'category', n.category, 'priority', n.priority,
    'title', n.title, 'body', n.body, 'href', n.href,
    'created_at', n.created_at, 'read_at', n.read_at
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  into visible_notifications
  from (
    select id, category, priority, title, body, href, created_at, read_at
    from public.notifications
    where user_id = actor_id
      and (required_permission is null or public.has_permission(required_permission))
      and (required_role is null or (public.current_platform_role() = required_role and public.has_permission('admin.access')))
    order by created_at desc, id desc
    limit 500
  ) n;

  select jsonb_build_object(
    'saved', true,
    'public_events', c.public_events,
    'public_announcements', c.public_announcements,
    'membership_opportunities', c.membership_opportunities,
    'updated_at', c.updated_at
  ) into outreach from public.notification_outreach_consent c where c.user_id = actor_id;
  outreach := coalesce(outreach, jsonb_build_object(
    'saved', false, 'public_events', false, 'public_announcements', false,
    'membership_opportunities', false, 'updated_at', null
  ));

  result := jsonb_set(result, '{notifications}', visible_notifications, true);
  return jsonb_set(result, '{notification_outreach_consent}', outreach, true);
end;
$$;
revoke all on function public.export_my_personal_data() from public, anon;
grant execute on function public.export_my_personal_data() to authenticated;
