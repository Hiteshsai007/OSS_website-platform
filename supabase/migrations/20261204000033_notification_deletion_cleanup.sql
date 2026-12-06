-- The privacy deletion workflow anonymizes a profile but retains its Auth row;
-- ON DELETE CASCADE alone therefore does not remove new notification metadata.
-- Registration IDs are only needed while processing a digest, so erase receipts
-- linked to the deleted account as either recipient or registrant.
create index president_event_digest_recipient_cleanup_idx on public.president_event_digest_receipts (recipient_id);
create index president_event_digest_registration_cleanup_idx on public.president_event_digest_receipts (registration_id);

create function public.purge_deleted_account_notification_metadata()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  target := case when tg_op = 'DELETE' then old.id else new.id end;
  delete from public.notification_outreach_consent where user_id = target;
  delete from public.president_event_digest_receipts where recipient_id = target;
  delete from public.president_event_digest_receipts r
  where r.registration_id in (select e.id from public.event_registrations e where e.user_id = target);
  delete from public.president_event_digest_runs where recipient_id = target;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.purge_deleted_account_notification_metadata() from public, anon, authenticated;

create trigger purge_notification_metadata_on_profile_deletion
after update of account_status on public.profiles
for each row when (new.account_status = 'deleted' and old.account_status is distinct from new.account_status)
execute function public.purge_deleted_account_notification_metadata();

-- Run before Auth's foreign-key cascades remove the registration rows that are
-- needed to locate receipts about a hard-deleted registrant.
create trigger purge_notification_metadata_on_auth_deletion
before delete on auth.users
for each row execute function public.purge_deleted_account_notification_metadata();
