-- Event feedback (anonymous & identified), consent-aware galleries, and photo removal requests (Issue #24)

-- Allow public/authenticated visitors to view completed events so post-event feedback & galleries remain accessible
create policy events_completed_public_read
on public.events for select to anon, authenticated
using (status = 'completed');

-- Helper: verify authenticated user with confirmed email, AAL2 MFA, and events.manage permission
create or replace function public.can_manage_events_mfa()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.role() = 'authenticated'
    and (select auth.uid()) is not null
    and coalesce((select auth.jwt())->>'aal', '') = 'aal2'
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and public.has_permission('events.manage');
$$;

revoke all on function public.can_manage_events_mfa() from public;
grant execute on function public.can_manage_events_mfa() to authenticated;

-- 1. Event feedback form configuration
create table public.event_feedback_forms (
  event_id uuid primary key references public.events(id) on delete cascade,
  is_open boolean not null default true,
  allow_anonymous boolean not null default true,
  audience text not null default 'authenticated'
    check (audience in ('authenticated', 'registered_only', 'attendees_only')),
  prompt_intro text not null default '' check (char_length(prompt_intro) <= 1000),
  questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 20),
  closes_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger event_feedback_forms_set_updated_at
before update on public.event_feedback_forms
for each row execute function public.set_updated_at();

alter table public.event_feedback_forms enable row level security;

create policy event_feedback_forms_visible_event_read
on public.event_feedback_forms for select to anon, authenticated
using (
  exists (
    select 1
    from public.events e
    where e.id = event_feedback_forms.event_id
      and e.status in ('published', 'completed')
  )
);

create policy event_feedback_forms_manager_read
on public.event_feedback_forms for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_feedback_forms from anon, authenticated;
grant select on public.event_feedback_forms to anon, authenticated;
grant select, insert, update on public.event_feedback_forms to service_role;

-- 2. Event feedback submissions (true anonymous privacy: schema enforces respondent_id IS NULL when anonymous)
create table public.event_feedback_submissions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  is_anonymous boolean not null default false,
  respondent_id uuid references auth.users(id) on delete set null,
  overall_rating smallint not null check (overall_rating between 1 and 5),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  written_feedback text not null default '' check (char_length(written_feedback) <= 4000),
  submitted_at timestamptz not null default now(),
  -- Anonymous submissions must never link a respondent; identified submissions may become NULL if the user is later hard-deleted
  check (not is_anonymous or respondent_id is null)
);

create index event_feedback_submissions_event_idx
  on public.event_feedback_submissions (event_id, submitted_at desc);

alter table public.event_feedback_submissions enable row level security;

create policy event_feedback_submissions_owner_read
on public.event_feedback_submissions for select to authenticated
using (respondent_id is not null and respondent_id = (select auth.uid()));

create policy event_feedback_submissions_manager_read
on public.event_feedback_submissions for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_feedback_submissions from anon, authenticated;
grant select on public.event_feedback_submissions to authenticated;
grant select, insert, update, delete on public.event_feedback_submissions to service_role;

-- 3. Unlinked duplicate-submission receipts (NO foreign key to submissions, coarse UTC date only to prevent timing correlation)
create table public.event_feedback_receipts (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  submitted_date date not null default ((now() at time zone 'UTC')::date),
  primary key (event_id, user_id)
);

alter table public.event_feedback_receipts enable row level security;

-- Strictly owner-only read: NOT even event managers can read receipts to deanonymize submissions!
create policy event_feedback_receipts_owner_read
on public.event_feedback_receipts for select to authenticated
using (user_id = (select auth.uid()));

revoke all on public.event_feedback_receipts from anon, authenticated;
grant select on public.event_feedback_receipts to authenticated;
grant select, insert, delete on public.event_feedback_receipts to service_role;

-- 4. Event gallery albums (visibility, ordering, archiving)
create table public.event_gallery_albums (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  visibility text not null default 'public'
    check (visibility in ('public', 'members', 'organizers_only')),
  display_order integer not null default 0 check (display_order >= 0),
  is_archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index event_gallery_albums_event_order_idx
  on public.event_gallery_albums (event_id, display_order asc, created_at asc);

create trigger event_gallery_albums_set_updated_at
before update on public.event_gallery_albums
for each row execute function public.set_updated_at();

alter table public.event_gallery_albums enable row level security;

create policy event_gallery_albums_public_read
on public.event_gallery_albums for select to anon, authenticated
using (
  not is_archived
  and visibility = 'public'
  and exists (
    select 1
    from public.events e
    where e.id = event_gallery_albums.event_id
      and e.status in ('published', 'completed')
      and e.eligibility = 'public'
  )
);

create policy event_gallery_albums_member_read
on public.event_gallery_albums for select to authenticated
using (
  not is_archived
  and visibility in ('public', 'members')
  and public.is_active_member((select auth.uid()))
  and exists (
    select 1
    from public.events e
    where e.id = event_gallery_albums.event_id
      and e.status in ('published', 'completed')
  )
);

create policy event_gallery_albums_manager_read
on public.event_gallery_albums for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_gallery_albums from anon, authenticated;
grant select on public.event_gallery_albums to anon, authenticated;
grant select, insert, update, delete on public.event_gallery_albums to service_role;

-- 5. Event gallery photos (consent-gated, ordered, archived/removed lifecycle, private storage path)
create table public.event_gallery_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  album_id uuid not null references public.event_gallery_albums(id) on delete cascade,
  storage_path text not null unique
    check (storage_path ~ '^events/[0-9a-f-]+/[0-9a-f-]+/[0-9a-f-]+\.(jpg|jpeg|png|webp|avif)$'),
  mime_type text not null
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/avif')),
  byte_size integer not null check (byte_size between 1 and 10485760),
  caption text not null default '' check (char_length(caption) <= 500),
  alt_text text not null check (char_length(btrim(alt_text)) between 3 and 300),
  photographer_credit text not null default '' check (char_length(photographer_credit) <= 120),
  display_order integer not null default 0 check (display_order >= 0),
  consent_status text not null default 'pending'
    check (consent_status in ('pending', 'verified', 'withdrawn')),
  consent_notes text not null default '' check (char_length(consent_notes) <= 500),
  visibility text not null default 'public'
    check (visibility in ('public', 'members', 'organizers_only')),
  status text not null default 'active'
    check (status in ('active', 'archived', 'removed')),
  archived_at timestamptz,
  removed_at timestamptz,
  storage_deleted_at timestamptz,
  removal_reason text check (removal_reason is null or char_length(removal_reason) <= 500),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'removed' or removed_at is not null)
);

create index event_gallery_photos_album_order_idx
  on public.event_gallery_photos (album_id, display_order asc, created_at asc);
create index event_gallery_photos_event_status_idx
  on public.event_gallery_photos (event_id, status, consent_status, visibility);

create trigger event_gallery_photos_set_updated_at
before update on public.event_gallery_photos
for each row execute function public.set_updated_at();

alter table public.event_gallery_photos enable row level security;

-- Public viewers ONLY see active, consent-verified, public photos in non-archived public albums of public events
create policy event_gallery_photos_public_read
on public.event_gallery_photos for select to anon, authenticated
using (
  status = 'active'
  and consent_status = 'verified'
  and visibility = 'public'
  and exists (
    select 1
    from public.event_gallery_albums a
    join public.events e on e.id = a.event_id
    where a.id = event_gallery_photos.album_id
      and a.event_id = event_gallery_photos.event_id
      and not a.is_archived
      and a.visibility = 'public'
      and e.status in ('published', 'completed')
      and e.eligibility = 'public'
  )
);

-- Active club members see active, consent-verified public/members photos in non-archived public/members albums
create policy event_gallery_photos_member_read
on public.event_gallery_photos for select to authenticated
using (
  status = 'active'
  and consent_status = 'verified'
  and visibility in ('public', 'members')
  and public.is_active_member((select auth.uid()))
  and exists (
    select 1
    from public.event_gallery_albums a
    join public.events e on e.id = a.event_id
    where a.id = event_gallery_photos.album_id
      and a.event_id = event_gallery_photos.event_id
      and not a.is_archived
      and a.visibility in ('public', 'members')
      and e.status in ('published', 'completed')
  )
);

create policy event_gallery_photos_manager_read
on public.event_gallery_photos for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_gallery_photos from anon, authenticated;
-- Restrict direct table reads to safe public display columns only (never expose consent_notes, storage_path, or removal_reason)
grant select (
  id, event_id, album_id, mime_type, byte_size, caption, alt_text,
  photographer_credit, display_order, consent_status, visibility, status,
  created_at, updated_at
) on public.event_gallery_photos to anon, authenticated;
grant select, insert, update, delete on public.event_gallery_photos to service_role;

-- Organizer-only loader returning internal photo moderation metadata (storage_path, consent_notes, purge state, removal_reason)
create or replace function public.list_managed_event_gallery_photos(p_event_id uuid)
returns table (
  id uuid,
  event_id uuid,
  album_id uuid,
  storage_path text,
  mime_type text,
  byte_size integer,
  caption text,
  alt_text text,
  photographer_credit text,
  display_order integer,
  consent_status text,
  consent_notes text,
  visibility text,
  status text,
  archived_at timestamptz,
  removed_at timestamptz,
  storage_deleted_at timestamptz,
  removal_reason text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('events.manage') then
    raise exception 'Event management permission is required' using errcode = '42501';
  end if;

  return query
  select
    p.id, p.event_id, p.album_id, p.storage_path, p.mime_type, p.byte_size,
    p.caption, p.alt_text, p.photographer_credit, p.display_order,
    p.consent_status, p.consent_notes, p.visibility, p.status,
    p.archived_at, p.removed_at, p.storage_deleted_at, p.removal_reason,
    p.created_at, p.updated_at
  from public.event_gallery_photos p
  where p.event_id = p_event_id
  order by p.display_order asc, p.created_at asc;
end;
$$;

revoke all on function public.list_managed_event_gallery_photos(uuid) from public, anon;
grant execute on function public.list_managed_event_gallery_photos(uuid) to authenticated;

-- 6. Private Supabase Storage bucket for event gallery media (never publicly exposed directly)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-gallery-media',
  'event-gallery-media',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Only MFA-verified event managers can directly touch raw storage objects; all visitor reads go through RLS-checked API routes
drop policy if exists "Event managers can manage gallery media" on storage.objects;
create policy "Event managers can manage gallery media"
on storage.objects
for all
to authenticated
using (
  bucket_id = 'event-gallery-media'
  and public.can_manage_events_mfa()
)
with check (
  bucket_id = 'event-gallery-media'
  and public.can_manage_events_mfa()
);

-- 7. Photo consent withdrawal / archive / removal requests
create table public.event_photo_removal_requests (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.event_gallery_photos(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  request_type text not null
    check (request_type in ('consent_withdrawn', 'archive_request', 'removal_request')),
  reason text not null check (char_length(btrim(reason)) between 5 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved_archived', 'approved_removed', 'rejected')),
  resolution_notes text check (resolution_notes is null or char_length(resolution_notes) <= 1000),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index event_photo_removal_requests_event_status_idx
  on public.event_photo_removal_requests (event_id, status, created_at desc);
create unique index event_photo_removal_requests_one_pending_per_user_photo
  on public.event_photo_removal_requests (photo_id, requester_id)
  where status = 'pending';

create trigger event_photo_removal_requests_set_updated_at
before update on public.event_photo_removal_requests
for each row execute function public.set_updated_at();

alter table public.event_photo_removal_requests enable row level security;

create policy event_photo_removal_requests_owner_read
on public.event_photo_removal_requests for select to authenticated
using (requester_id = (select auth.uid()));

create policy event_photo_removal_requests_manager_read
on public.event_photo_removal_requests for select to authenticated
using (public.has_permission('events.manage'));

revoke all on public.event_photo_removal_requests from anon, authenticated;
grant select on public.event_photo_removal_requests to authenticated;
grant select, insert, update on public.event_photo_removal_requests to service_role;

-- 8. Organizer RPC: Configure event feedback form (AAL2 + events.manage)
create or replace function public.upsert_event_feedback_form(
  p_event_id uuid,
  p_is_open boolean,
  p_allow_anonymous boolean,
  p_audience text,
  p_prompt_intro text,
  p_questions jsonb,
  p_closes_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  q jsonb;
  q_type text;
  q_id text;
  q_label text;
  seen_ids text[] := '{}'::text[];
begin
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Event not found' using errcode = '22023';
  end if;

  if p_audience not in ('authenticated', 'registered_only', 'attendees_only') then
    raise exception 'Invalid feedback audience setting' using errcode = '22023';
  end if;

  if p_questions is null or jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) > 20 then
    raise exception 'Feedback questions must be an array of at most 20 items' using errcode = '22023';
  end if;

  for q in select value from jsonb_array_elements(p_questions)
  loop
    if jsonb_typeof(q) <> 'object' then
      raise exception 'Each feedback question must be an object' using errcode = '22023';
    end if;
    q_id := btrim(coalesce(q->>'id', ''));
    q_label := btrim(coalesce(q->>'label', ''));
    q_type := coalesce(q->>'type', '');

    if q_id !~ '^[a-z0-9][a-z0-9_-]{0,47}$' then
      raise exception 'Question ID must be a lowercase slug' using errcode = '22023';
    end if;
    if q_id = any(seen_ids) then
      raise exception 'Duplicate question ID in feedback form' using errcode = '22023';
    end if;
    seen_ids := array_append(seen_ids, q_id);

    if char_length(q_label) not between 2 and 240 then
      raise exception 'Question label must be between 2 and 240 characters' using errcode = '22023';
    end if;
    if q_type not in ('rating', 'multiple_choice', 'text') then
      raise exception 'Invalid feedback question type' using errcode = '22023';
    end if;
    if q_type = 'multiple_choice' then
      if jsonb_typeof(q->'options') <> 'array'
         or jsonb_array_length(q->'options') not between 2 and 12 then
        raise exception 'Multiple choice questions require 2 to 12 options' using errcode = '22023';
      end if;
    end if;
  end loop;

  insert into public.event_feedback_forms (
    event_id, is_open, allow_anonymous, audience, prompt_intro, questions, closes_at, updated_by
  ) values (
    p_event_id,
    coalesce(p_is_open, true),
    coalesce(p_allow_anonymous, true),
    p_audience,
    left(btrim(coalesce(p_prompt_intro, '')), 1000),
    p_questions,
    p_closes_at,
    actor_id
  )
  on conflict (event_id) do update set
    is_open = excluded.is_open,
    allow_anonymous = excluded.allow_anonymous,
    audience = excluded.audience,
    prompt_intro = excluded.prompt_intro,
    questions = excluded.questions,
    closes_at = excluded.closes_at,
    updated_by = excluded.updated_by;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_feedback_form.updated',
    'event',
    p_event_id::text,
    jsonb_build_object(
      'is_open', p_is_open,
      'allow_anonymous', p_allow_anonymous,
      'audience', p_audience,
      'question_count', jsonb_array_length(p_questions)
    )
  );

  return p_event_id;
end;
$$;

revoke all on function public.upsert_event_feedback_form(uuid, boolean, boolean, text, text, jsonb, timestamptz) from public, anon;
grant execute on function public.upsert_event_feedback_form(uuid, boolean, boolean, text, text, jsonb, timestamptz) to authenticated;

-- 9. Participant RPC: Submit event feedback (anonymous or identified, strict duplicate control)
create or replace function public.submit_event_feedback(
  p_event_id uuid,
  p_is_anonymous boolean,
  p_overall_rating integer,
  p_answers jsonb default '{}'::jsonb,
  p_written_feedback text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  ev public.events%rowtype;
  form_row public.event_feedback_forms%rowtype;
  reg_status text;
  q jsonb;
  q_id text;
  q_type text;
  q_required boolean;
  ans jsonb;
  ans_text text;
  ans_num integer;
  sanitized_answers jsonb := '{}'::jsonb;
  submission_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to submit event feedback' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    raise exception 'Verify your email address with an active account before submitting feedback'
      using errcode = '42501';
  end if;

  select * into ev
  from public.events
  where id = p_event_id
    and status in ('published', 'completed');

  if not found then
    raise exception 'Feedback is not available for this event' using errcode = '22023';
  end if;

  if ev.eligibility = 'members' and not public.is_active_member(actor_id) then
    raise exception 'This event is restricted to active club members' using errcode = '42501';
  end if;

  select * into form_row
  from public.event_feedback_forms
  where event_id = p_event_id;

  if not found or not form_row.is_open then
    raise exception 'Feedback is currently closed for this event' using errcode = '22023';
  end if;

  if form_row.closes_at is not null and form_row.closes_at <= now() then
    raise exception 'The feedback deadline for this event has passed' using errcode = '22023';
  end if;

  if p_is_anonymous and not form_row.allow_anonymous then
    raise exception 'Anonymous feedback is disabled for this event' using errcode = '22023';
  end if;

  if form_row.audience in ('registered_only', 'attendees_only') then
    select status into reg_status
    from public.event_registrations
    where event_id = p_event_id
      and user_id = actor_id;

    if form_row.audience = 'attendees_only' and coalesce(reg_status, '') <> 'attended' then
      raise exception 'Only verified event attendees can submit feedback for this event'
        using errcode = '42501';
    end if;

    if form_row.audience = 'registered_only'
       and coalesce(reg_status, '') not in ('registered', 'approved', 'attended') then
      raise exception 'Only registered participants can submit feedback for this event'
        using errcode = '42501';
    end if;
  end if;

  if p_overall_rating is null or p_overall_rating not between 1 and 5 then
    raise exception 'Overall rating must be between 1 and 5' using errcode = '22023';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Feedback answers must be a JSON object' using errcode = '22023';
  end if;

  if char_length(coalesce(p_written_feedback, '')) > 4000 then
    raise exception 'Written feedback cannot exceed 4,000 characters' using errcode = '22023';
  end if;

  -- Validate every configured question against submitted answers
  for q in select value from jsonb_array_elements(form_row.questions)
  loop
    q_id := q->>'id';
    q_type := q->>'type';
    q_required := coalesce((q->>'required')::boolean, false);
    ans := p_answers->q_id;

    if ans is null or jsonb_typeof(ans) = 'null' or (jsonb_typeof(ans) = 'string' and btrim(ans #>> '{}') = '') then
      if q_required then
        raise exception 'Please answer required question: %', (q->>'label') using errcode = '22023';
      end if;
      continue;
    end if;

    if q_type = 'rating' then
      if jsonb_typeof(ans) <> 'number' then
        raise exception 'Rating answer must be an integer between 1 and 5' using errcode = '22023';
      end if;
      ans_num := (ans #>> '{}')::integer;
      if ans_num not between 1 and 5 then
        raise exception 'Rating answer must be between 1 and 5' using errcode = '22023';
      end if;
      sanitized_answers := sanitized_answers || jsonb_build_object(q_id, ans_num);
    elsif q_type = 'multiple_choice' then
      if jsonb_typeof(ans) <> 'string' then
        raise exception 'Multiple choice answer must be a string option' using errcode = '22023';
      end if;
      ans_text := ans #>> '{}';
      if not exists (
        select 1
        from jsonb_array_elements_text(q->'options') opt(val)
        where opt.val = ans_text
      ) then
        raise exception 'Selected option is not valid for question: %', (q->>'label') using errcode = '22023';
      end if;
      sanitized_answers := sanitized_answers || jsonb_build_object(q_id, ans_text);
    elsif q_type = 'text' then
      if jsonb_typeof(ans) <> 'string' then
        raise exception 'Written answer must be text' using errcode = '22023';
      end if;
      ans_text := btrim(ans #>> '{}');
      if char_length(ans_text) > 2000 then
        raise exception 'Written question answer cannot exceed 2,000 characters' using errcode = '22023';
      end if;
      if char_length(ans_text) > 0 then
        sanitized_answers := sanitized_answers || jsonb_build_object(q_id, ans_text);
      end if;
    end if;
  end loop;

  -- Enforce one submission per participant per event in separate unlinked receipt table
  begin
    insert into public.event_feedback_receipts (event_id, user_id)
    values (p_event_id, actor_id);
  exception when unique_violation then
    raise exception 'You have already submitted feedback for this event' using errcode = '23505';
  end;

  -- Store response; when anonymous, respondent_id is strictly NULL so even organizers cannot trace it
  insert into public.event_feedback_submissions (
    event_id,
    is_anonymous,
    respondent_id,
    overall_rating,
    answers,
    written_feedback
  ) values (
    p_event_id,
    coalesce(p_is_anonymous, false),
    case when coalesce(p_is_anonymous, false) then null else actor_id end,
    p_overall_rating::smallint,
    sanitized_answers,
    btrim(coalesce(p_written_feedback, ''))
  )
  returning id into submission_id;

  return submission_id;
end;
$$;

revoke all on function public.submit_event_feedback(uuid, boolean, integer, jsonb, text) from public, anon;
grant execute on function public.submit_event_feedback(uuid, boolean, integer, jsonb, text) to authenticated;

-- 10. Organizer RPC: Aggregate event feedback summary (invoker + events.manage)
create or replace function public.get_event_feedback_summary(p_event_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  summary jsonb;
begin
  if not public.has_permission('events.manage') then
    raise exception 'Event management permission is required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_responses', count(*)::integer,
    'anonymous_responses', count(*) filter (where is_anonymous)::integer,
    'identified_responses', count(*) filter (where not is_anonymous)::integer,
    'average_rating', coalesce(round(avg(overall_rating)::numeric, 2), 0),
    'rating_distribution', jsonb_build_object(
      '1', count(*) filter (where overall_rating = 1)::integer,
      '2', count(*) filter (where overall_rating = 2)::integer,
      '3', count(*) filter (where overall_rating = 3)::integer,
      '4', count(*) filter (where overall_rating = 4)::integer,
      '5', count(*) filter (where overall_rating = 5)::integer
    )
  )
  into summary
  from public.event_feedback_submissions
  where event_id = p_event_id;

  return coalesce(summary, jsonb_build_object(
    'total_responses', 0,
    'anonymous_responses', 0,
    'identified_responses', 0,
    'average_rating', 0,
    'rating_distribution', jsonb_build_object('1', 0, '2', 0, '3', 0, '4', 0, '5', 0)
  ));
end;
$$;

revoke all on function public.get_event_feedback_summary(uuid) from public, anon;
grant execute on function public.get_event_feedback_summary(uuid) to authenticated;

-- 11. Organizer RPC: Create or update event gallery album (AAL2 + events.manage)
create or replace function public.upsert_event_gallery_album(
  p_album_id uuid,
  p_event_id uuid,
  p_title text,
  p_description text,
  p_visibility text,
  p_display_order integer,
  p_is_archived boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  normalized_title text := btrim(coalesce(p_title, ''));
  result_id uuid;
begin
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Event not found' using errcode = '22023';
  end if;

  if char_length(normalized_title) not between 1 and 120 then
    raise exception 'Album title must be between 1 and 120 characters' using errcode = '22023';
  end if;

  if p_visibility not in ('public', 'members', 'organizers_only') then
    raise exception 'Invalid album visibility' using errcode = '22023';
  end if;

  if p_album_id is null then
    insert into public.event_gallery_albums (
      event_id, title, description, visibility, display_order, is_archived, created_by
    ) values (
      p_event_id,
      normalized_title,
      left(btrim(coalesce(p_description, '')), 1000),
      p_visibility,
      greatest(coalesce(p_display_order, 0), 0),
      coalesce(p_is_archived, false),
      actor_id
    )
    returning id into result_id;
  else
    update public.event_gallery_albums
    set title = normalized_title,
        description = left(btrim(coalesce(p_description, '')), 1000),
        visibility = p_visibility,
        display_order = greatest(coalesce(p_display_order, 0), 0),
        is_archived = coalesce(p_is_archived, false)
    where id = p_album_id
      and event_id = p_event_id
    returning id into result_id;

    if result_id is null then
      raise exception 'Gallery album not found for this event' using errcode = '22023';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    case when p_album_id is null then 'event_gallery_album.created' else 'event_gallery_album.updated' end,
    'event_gallery_album',
    result_id::text,
    jsonb_build_object(
      'event_id', p_event_id,
      'visibility', p_visibility,
      'is_archived', coalesce(p_is_archived, false)
    )
  );

  return result_id;
end;
$$;

revoke all on function public.upsert_event_gallery_album(uuid, uuid, text, text, text, integer, boolean) from public, anon;
grant execute on function public.upsert_event_gallery_album(uuid, uuid, text, text, text, integer, boolean) to authenticated;

-- 12. Organizer RPC: Register uploaded photo metadata (AAL2 + events.manage)
create or replace function public.create_event_gallery_photo(
  p_event_id uuid,
  p_album_id uuid,
  p_storage_path text,
  p_mime_type text,
  p_byte_size integer,
  p_caption text,
  p_alt_text text,
  p_photographer_credit text,
  p_consent_status text,
  p_consent_notes text,
  p_visibility text,
  p_display_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  photo_id uuid;
begin
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.event_gallery_albums a
    where a.id = p_album_id
      and a.event_id = p_event_id
  ) then
    raise exception 'Gallery album does not belong to this event' using errcode = '22023';
  end if;

  if p_consent_status not in ('pending', 'verified', 'withdrawn') then
    raise exception 'Invalid photo consent status' using errcode = '22023';
  end if;

  if p_visibility not in ('public', 'members', 'organizers_only') then
    raise exception 'Invalid photo visibility' using errcode = '22023';
  end if;

  insert into public.event_gallery_photos (
    event_id, album_id, storage_path, mime_type, byte_size,
    caption, alt_text, photographer_credit, display_order,
    consent_status, consent_notes, visibility, status, uploaded_by
  ) values (
    p_event_id,
    p_album_id,
    p_storage_path,
    p_mime_type,
    p_byte_size,
    left(btrim(coalesce(p_caption, '')), 500),
    left(btrim(coalesce(p_alt_text, '')), 300),
    left(btrim(coalesce(p_photographer_credit, '')), 120),
    greatest(coalesce(p_display_order, 0), 0),
    p_consent_status,
    left(btrim(coalesce(p_consent_notes, '')), 500),
    p_visibility,
    'active',
    actor_id
  )
  returning id into photo_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_gallery_photo.uploaded',
    'event_gallery_photo',
    photo_id::text,
    jsonb_build_object(
      'event_id', p_event_id,
      'album_id', p_album_id,
      'consent_status', p_consent_status,
      'visibility', p_visibility
    )
  );

  return photo_id;
end;
$$;

revoke all on function public.create_event_gallery_photo(uuid, uuid, text, text, integer, text, text, text, text, text, text, integer) from public, anon;
grant execute on function public.create_event_gallery_photo(uuid, uuid, text, text, integer, text, text, text, text, text, text, integer) to authenticated;

-- 13. Organizer RPC: Update photo metadata, consent, visibility, order, or archive/remove status (AAL2 + events.manage)
create or replace function public.update_event_gallery_photo(
  p_photo_id uuid,
  p_album_id uuid,
  p_caption text,
  p_alt_text text,
  p_photographer_credit text,
  p_display_order integer,
  p_consent_status text,
  p_consent_notes text,
  p_visibility text,
  p_status text,
  p_removal_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  existing_photo public.event_gallery_photos%rowtype;
begin
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  select * into existing_photo
  from public.event_gallery_photos
  where id = p_photo_id
  for update;

  if not found then
    raise exception 'Gallery photo not found' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.event_gallery_albums a
    where a.id = p_album_id
      and a.event_id = existing_photo.event_id
  ) then
    raise exception 'Target album does not belong to this event' using errcode = '22023';
  end if;

  if p_consent_status not in ('pending', 'verified', 'withdrawn') then
    raise exception 'Invalid photo consent status' using errcode = '22023';
  end if;

  if p_visibility not in ('public', 'members', 'organizers_only') then
    raise exception 'Invalid photo visibility' using errcode = '22023';
  end if;

  if p_status not in ('active', 'archived', 'removed') then
    raise exception 'Invalid photo status' using errcode = '22023';
  end if;

  -- Removal is terminal so purged or pending-purge photos can never be resurrected
  if existing_photo.status = 'removed' and p_status <> 'removed' then
    raise exception 'Removed photos cannot be restored or archived' using errcode = '22023';
  end if;

  update public.event_gallery_photos
  set album_id = p_album_id,
      caption = left(btrim(coalesce(p_caption, '')), 500),
      alt_text = left(btrim(coalesce(p_alt_text, '')), 300),
      photographer_credit = left(btrim(coalesce(p_photographer_credit, '')), 120),
      display_order = greatest(coalesce(p_display_order, 0), 0),
      consent_status = p_consent_status,
      consent_notes = left(btrim(coalesce(p_consent_notes, '')), 500),
      visibility = p_visibility,
      status = p_status,
      archived_at = case
        when p_status = 'archived' then coalesce(existing_photo.archived_at, now())
        when p_status = 'active' then null
        else existing_photo.archived_at
      end,
      removed_at = case
        when p_status = 'removed' then coalesce(existing_photo.removed_at, now())
        else null
      end,
      removal_reason = case
        when p_status = 'removed' then nullif(left(btrim(coalesce(p_removal_reason, '')), 500), '')
        else null
      end
  where id = p_photo_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_gallery_photo.updated',
    'event_gallery_photo',
    p_photo_id::text,
    jsonb_build_object(
      'event_id', existing_photo.event_id,
      'consent_status', p_consent_status,
      'visibility', p_visibility,
      'status', p_status
    )
  );

  return p_photo_id;
end;
$$;

revoke all on function public.update_event_gallery_photo(uuid, uuid, text, text, text, integer, text, text, text, text, text) from public, anon;
grant execute on function public.update_event_gallery_photo(uuid, uuid, text, text, text, integer, text, text, text, text, text) to authenticated;

-- 14. Participant RPC: Submit photo consent withdrawal, archive, or removal request
create or replace function public.submit_event_photo_removal_request(
  p_photo_id uuid,
  p_request_type text,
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
  photo_row public.event_gallery_photos%rowtype;
  album_row public.event_gallery_albums%rowtype;
  ev_row public.events%rowtype;
  existing_request public.event_photo_removal_requests%rowtype;
  request_id uuid;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'Sign in to submit a photo removal or consent request' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users u
    join public.profiles pr on pr.id = u.id
    where u.id = actor_id
      and u.email_confirmed_at is not null
      and pr.account_status = 'active'
  ) then
    raise exception 'Verify your email address with an active account before submitting requests'
      using errcode = '42501';
  end if;

  if p_request_type not in ('consent_withdrawn', 'archive_request', 'removal_request') then
    raise exception 'Invalid photo request type' using errcode = '22023';
  end if;

  if char_length(normalized_reason) not between 5 and 1000 then
    raise exception 'Please provide a reason between 5 and 1,000 characters' using errcode = '22023';
  end if;

  select * into photo_row
  from public.event_gallery_photos
  where id = p_photo_id
    and status = 'active'
  for update;

  if not found then
    raise exception 'Photo not found or already removed' using errcode = '22023';
  end if;

  select * into album_row from public.event_gallery_albums where id = photo_row.album_id;
  select * into ev_row from public.events where id = photo_row.event_id;

  -- Confirm caller is authorized to view this photo before accepting a request
  if not (
    public.has_permission('events.manage')
    or (
      photo_row.consent_status = 'verified'
      and not album_row.is_archived
      and ev_row.status in ('published', 'completed')
      and (
        (photo_row.visibility = 'public' and album_row.visibility = 'public' and ev_row.eligibility = 'public')
        or (
          photo_row.visibility in ('public', 'members')
          and album_row.visibility in ('public', 'members')
          and public.is_active_member(actor_id)
        )
      )
    )
  ) then
    raise exception 'Photo not found or unavailable' using errcode = '22023';
  end if;

  select * into existing_request
  from public.event_photo_removal_requests
  where photo_id = photo_row.id
    and requester_id = actor_id
    and status = 'pending'
  for update;

  if found then
    if p_request_type = 'consent_withdrawn'
       and existing_request.request_type <> 'consent_withdrawn' then
      -- Escalate existing pending archive/removal request to immediate consent withdrawal
      update public.event_photo_removal_requests
      set request_type = 'consent_withdrawn',
          reason = normalized_reason
      where id = existing_request.id
      returning id into request_id;
    else
      raise exception 'You already have a pending request for this photo' using errcode = '23505';
    end if;
  else
    insert into public.event_photo_removal_requests (
      photo_id, event_id, requester_id, request_type, reason, status
    ) values (
      photo_row.id, photo_row.event_id, actor_id, p_request_type, normalized_reason, 'pending'
    )
    returning id into request_id;
  end if;

  -- Privacy-first precautionary takedown: immediately hide photo when consent is withdrawn
  if p_request_type = 'consent_withdrawn' then
    update public.event_gallery_photos
    set consent_status = 'withdrawn',
        consent_notes = left('Consent withdrawal requested by participant (pending organizer review)', 500)
    where id = photo_row.id;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_photo_removal_request.submitted',
    'event_photo_removal_request',
    request_id::text,
    jsonb_build_object(
      'photo_id', photo_row.id,
      'event_id', photo_row.event_id,
      'request_type', p_request_type
    )
  );

  return request_id;
end;
$$;

revoke all on function public.submit_event_photo_removal_request(uuid, text, text) from public, anon;
grant execute on function public.submit_event_photo_removal_request(uuid, text, text) to authenticated;

-- 15. Organizer RPC: Resolve photo removal / consent request (AAL2 + events.manage)
create or replace function public.resolve_event_photo_removal_request(
  p_request_id uuid,
  p_decision text,
  p_resolution_notes text,
  p_restore_consent boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_photo_id uuid;
  photo_row public.event_gallery_photos%rowtype;
  req_row public.event_photo_removal_requests%rowtype;
  normalized_notes text := btrim(coalesce(p_resolution_notes, ''));
begin
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  if p_decision not in ('approved_archived', 'approved_removed', 'rejected') then
    raise exception 'Invalid resolution decision' using errcode = '22023';
  end if;

  if char_length(normalized_notes) not between 3 and 1000 then
    raise exception 'Resolution notes must be between 3 and 1,000 characters' using errcode = '22023';
  end if;

  -- Determine target photo first, then lock in canonical order (photo -> request) matching submit_event_photo_removal_request to prevent deadlocks
  select photo_id into target_photo_id
  from public.event_photo_removal_requests
  where id = p_request_id;

  if target_photo_id is null then
    raise exception 'Photo removal request not found' using errcode = '22023';
  end if;

  select * into photo_row
  from public.event_gallery_photos
  where id = target_photo_id
  for update;

  select * into req_row
  from public.event_photo_removal_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Photo removal request not found' using errcode = '22023';
  end if;

  if req_row.status <> 'pending' then
    raise exception 'This request has already been resolved' using errcode = '22023';
  end if;

  update public.event_photo_removal_requests
  set status = p_decision,
      resolution_notes = normalized_notes,
      resolved_by = actor_id,
      resolved_at = now()
  where id = p_request_id;

  if p_decision = 'approved_archived' then
    -- Removal is terminal: archiving another request never overwrites an already-removed photo
    update public.event_gallery_photos
    set status = case when status = 'removed' then 'removed' else 'archived' end,
        archived_at = case when status = 'removed' then archived_at else coalesce(archived_at, now()) end,
        consent_status = case
          when req_row.request_type = 'consent_withdrawn' then 'withdrawn'
          else consent_status
        end
    where id = req_row.photo_id;
  elsif p_decision = 'approved_removed' then
    update public.event_gallery_photos
    set status = 'removed',
        removed_at = coalesce(removed_at, now()),
        removal_reason = coalesce(removal_reason, left(normalized_notes, 500)),
        consent_status = case
          when req_row.request_type = 'consent_withdrawn' then 'withdrawn'
          else consent_status
        end
    where id = req_row.photo_id;
  elsif p_decision = 'rejected' and coalesce(p_restore_consent, false) then
    -- Only restore consent if photo is still active and no other pending consent_withdrawn request remains
    if not exists (
      select 1
      from public.event_photo_removal_requests other_req
      where other_req.photo_id = req_row.photo_id
        and other_req.id <> req_row.id
        and other_req.status = 'pending'
        and other_req.request_type = 'consent_withdrawn'
    ) then
      update public.event_gallery_photos
      set consent_status = 'verified',
          consent_notes = left('Consent re-verified by organizer: ' || normalized_notes, 500)
      where id = req_row.photo_id
        and status = 'active';
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_photo_removal_request.resolved',
    'event_photo_removal_request',
    p_request_id::text,
    jsonb_build_object(
      'photo_id', req_row.photo_id,
      'decision', p_decision,
      'restore_consent', coalesce(p_restore_consent, false)
    )
  );

  return p_request_id;
end;
$$;

revoke all on function public.resolve_event_photo_removal_request(uuid, text, text, boolean) from public, anon;
grant execute on function public.resolve_event_photo_removal_request(uuid, text, text, boolean) to authenticated;

-- 16. Organizer RPC: Record durable confirmation that a removed photo's storage object was deleted
create or replace function public.mark_event_gallery_photo_storage_deleted(
  p_photo_id uuid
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
  if not public.can_manage_events_mfa() then
    raise exception 'Verified event manager permission with MFA is required'
      using errcode = '42501';
  end if;

  update public.event_gallery_photos
  set storage_deleted_at = coalesce(storage_deleted_at, now())
  where id = p_photo_id
    and status = 'removed'
  returning id into updated_id;

  if updated_id is null then
    raise exception 'Removed gallery photo not found' using errcode = '22023';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'event_gallery_photo.storage_purged',
    'event_gallery_photo',
    updated_id::text,
    '{}'::jsonb
  );

  return updated_id;
end;
$$;

revoke all on function public.mark_event_gallery_photo_storage_deleted(uuid) from public, anon;
grant execute on function public.mark_event_gallery_photo_storage_deleted(uuid) to authenticated;
