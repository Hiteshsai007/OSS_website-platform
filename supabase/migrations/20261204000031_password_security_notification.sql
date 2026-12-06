-- Auth can re-encrypt password hashes on sign-in without a password change, so
-- observing auth.users.encrypted_password would produce false security alerts.
-- Instead, consume only Auth's explicit user_updated_password audit event. This
-- covers the user Auth update path only when Postgres Auth audit logs are enabled
-- and that Auth version emits the event. Other paths remain out of scope.
-- The audit event and notice are in the same transaction; an insert failure
-- will fail the associated Auth operation. Verify actual provider behavior in
-- isolated staging before enabling this migration in production.
create function public.notify_auth_password_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  if new.payload ->> 'action' is distinct from 'user_updated_password'
    or coalesce(new.payload ->> 'actor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return new;
  end if;
  recipient := (new.payload ->> 'actor_id')::uuid;
  if not exists (select 1 from auth.users u where u.id = recipient) then
    return new;
  end if;
  insert into public.notifications (user_id, category, title, body, href, priority)
  values (
    recipient, 'security', 'Account password changed',
    'Your account password was changed. If you did not authorize this, reset your password and contact the club team.',
    '/dashboard/settings', 'critical'
  );
  return new;
end;
$$;
revoke all on function public.notify_auth_password_update() from public, anon, authenticated;

create trigger auth_password_update_security_notification
after insert on auth.audit_log_entries
for each row execute function public.notify_auth_password_update();
