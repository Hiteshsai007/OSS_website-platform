-- Separate consent for optional discovery messages. A missing row means no
-- consent; existing transactional notification preferences remain unchanged.
-- This migration does not send any messages.
create table public.notification_outreach_consent (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_events boolean not null default false,
  public_announcements boolean not null default false,
  membership_opportunities boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.notification_outreach_consent enable row level security;
revoke all on public.notification_outreach_consent from public, anon, authenticated;
grant select on public.notification_outreach_consent to authenticated;
grant insert (user_id, public_events, public_announcements, membership_opportunities)
  on public.notification_outreach_consent to authenticated;
grant update (user_id, public_events, public_announcements, membership_opportunities)
  on public.notification_outreach_consent to authenticated;

create policy notification_outreach_consent_owner_read
on public.notification_outreach_consent for select to authenticated
using (user_id = (select auth.uid()));

create policy notification_outreach_consent_owner_insert
on public.notification_outreach_consent for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.account_status = 'active')
);

create policy notification_outreach_consent_owner_update
on public.notification_outreach_consent for update to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.account_status = 'active')
);

create trigger notification_outreach_consent_set_updated_at
before update on public.notification_outreach_consent
for each row execute function public.set_updated_at();
