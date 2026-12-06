-- Alert eligible recruitment managers when a membership intake application is
-- submitted. This is a prospective notification, not a grant of review access.
create function public.notify_membership_application_reviewers()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare reviewer record;
begin
  if not exists (select 1 from public.recruitment_cycles c where c.id = new.cycle_id and c.membership_intake) then
    return new;
  end if;

  for reviewer in
    select distinct a.user_id
    from public.leadership_assignments a
    where a.revoked_at is null and a.user_id is not null
      and a.user_id <> new.applicant_id
      and public.has_recruitment_permission_for_user(a.user_id)
      and coalesce((select p.in_app_enabled from public.notification_preferences p
        where p.user_id = a.user_id and p.category = 'recruitment'), true)
  loop
    -- Avoid exposing applicant information if the recipient's authorization
    -- changes before the notification is read.
    insert into public.notifications (user_id, category, title, body, href)
    values (reviewer.user_id, 'recruitment', 'New membership application',
      'A membership application has been submitted for review.',
      '/admin/recruitment?cycle=' || new.cycle_id::text);
  end loop;
  return new;
end;
$$;
revoke all on function public.notify_membership_application_reviewers() from public, anon, authenticated;
create trigger recruitment_notify_membership_reviewers
after insert on public.recruitment_applications
for each row execute function public.notify_membership_application_reviewers();
