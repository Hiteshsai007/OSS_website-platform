-- Real-time notification delivery hardening & Realtime publication
-- Issue #79 (PRD sections 19.1, 20.2)
--
-- 1. Ensure public.notifications uses REPLICA IDENTITY FULL so Realtime UPDATE/DELETE
--    events carry complete old row state (user_id, read_at) for RLS and unread deltas.
-- 2. Register public.notifications in the supabase_realtime publication idempotently.
-- 3. Add partial index on unread notifications for fast header badge & unread queries.
-- 4. Reinforce explicit anon privilege revocation and authenticated-scoped RLS policies.

alter table public.notifications replica identity full;

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

-- Explicitly enforce least-privilege grants and authenticated-only RLS policies
revoke all on public.notifications from anon;
revoke insert, delete on public.notifications from authenticated;
revoke update on public.notifications from authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

drop policy if exists notifications_owner_read on public.notifications;
create policy notifications_owner_read
on public.notifications for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists notifications_owner_update on public.notifications;
create policy notifications_owner_update
on public.notifications for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
