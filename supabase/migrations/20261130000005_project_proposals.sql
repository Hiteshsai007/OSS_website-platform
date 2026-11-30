create table public.project_proposals (
  id uuid primary key default gen_random_uuid(),
  proposer_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  short_description text not null default '',
  problem_statement text not null default '',
  proposed_solution text not null default '',
  objectives text[] not null default '{}',
  expected_outcomes text not null default '',
  technologies text[] not null default '{}',
  domain text not null default 'other'
    check (domain = lower(domain) and domain ~ '^[a-z0-9][a-z0-9_-]*$'),
  timeline text not null default '',
  milestones text[] not null default '{}',
  required_skills text[] not null default '{}',
  proposed_team text[] not null default '{}',
  repository_url text
    check (repository_url is null or repository_url ~ '^https://[^[:space:]]+$'),
  supporting_documentation_url text
    check (
      supporting_documentation_url is null
      or supporting_documentation_url ~ '^https://[^[:space:]]+$'
    ),
  visibility text not null default 'public'
    check (visibility in ('public', 'registered', 'members')),
  proposed_project_lead text,
  submission_rationale text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'under_review', 'approved', 'rejected')),
  review_notes text,
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  project_id uuid unique references public.projects(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    status = 'draft'
    or (
      length(trim(title)) > 0
      and length(trim(short_description)) > 0
      and length(trim(problem_statement)) > 0
      and length(trim(proposed_solution)) > 0
      and cardinality(objectives) > 0
      and length(trim(expected_outcomes)) > 0
      and cardinality(technologies) > 0
      and length(trim(timeline)) > 0
      and cardinality(milestones) > 0
      and cardinality(required_skills) > 0
      and cardinality(proposed_team) > 0
      and length(trim(submission_rationale)) > 0
    )
  ),
  check (
    char_length(title) <= 120
    and char_length(short_description) <= 300
    and char_length(problem_statement) <= 4000
    and char_length(proposed_solution) <= 4000
    and char_length(expected_outcomes) <= 3000
    and char_length(domain) <= 40
    and char_length(timeline) <= 300
    and char_length(submission_rationale) <= 2000
    and coalesce(char_length(proposed_project_lead), 0) <= 120
    and cardinality(objectives) <= 20
    and cardinality(technologies) <= 20
    and cardinality(milestones) <= 20
    and cardinality(required_skills) <= 20
    and cardinality(proposed_team) <= 20
  ),
  check (
    array_position(objectives, '') is null
    and array_position(technologies, '') is null
    and array_position(milestones, '') is null
    and array_position(required_skills, '') is null
    and array_position(proposed_team, '') is null
  ),
  check (
    coalesce(char_length(repository_url), 0) <= 2048
    and coalesce(char_length(supporting_documentation_url), 0) <= 2048
  ),
  check (
    (status in ('draft', 'submitted') and reviewed_by is null and reviewed_at is null and project_id is null and review_notes is null)
    or (status = 'under_review' and reviewed_by is not null and reviewed_at is not null and project_id is null)
    or (status = 'approved' and reviewed_by is not null and reviewed_at is not null and project_id is not null)
    or (
      status = 'rejected'
      and reviewed_by is not null
      and reviewed_at is not null
      and project_id is null
      and length(trim(coalesce(review_notes, ''))) > 0
    )
  ),
  check (review_notes is null or char_length(review_notes) <= 4000)
);

create index project_proposals_proposer_updated_idx
  on public.project_proposals (proposer_id, updated_at desc);
create index project_proposals_status_created_idx
  on public.project_proposals (status, created_at);

alter table public.project_proposals enable row level security;

create policy project_proposals_owner_read
on public.project_proposals for select to authenticated
using (proposer_id = (select auth.uid()));

create policy project_proposals_manager_read
on public.project_proposals for select to authenticated
using (public.has_permission('projects.manage'));

create policy project_proposals_owner_insert
on public.project_proposals for insert to authenticated
with check (
  proposer_id = (select auth.uid())
  and status in ('draft', 'submitted')
  and reviewed_by is null
  and reviewed_at is null
  and review_notes is null
  and project_id is null
);

create policy project_proposals_owner_update_draft
on public.project_proposals for update to authenticated
using (proposer_id = (select auth.uid()) and status = 'draft')
with check (
  proposer_id = (select auth.uid())
  and status in ('draft', 'submitted')
  and reviewed_by is null
  and reviewed_at is null
  and review_notes is null
  and project_id is null
);

create trigger project_proposals_set_updated_at
before update on public.project_proposals
for each row execute function public.set_updated_at();

create trigger project_proposals_audit
after insert or update or delete on public.project_proposals
for each row execute function public.record_security_audit();

revoke all on public.project_proposals from anon, authenticated;
grant select on public.project_proposals to authenticated;
grant insert (
  proposer_id,
  title,
  short_description,
  problem_statement,
  proposed_solution,
  objectives,
  expected_outcomes,
  technologies,
  domain,
  timeline,
  milestones,
  required_skills,
  proposed_team,
  repository_url,
  supporting_documentation_url,
  visibility,
  proposed_project_lead,
  submission_rationale,
  status
) on public.project_proposals to authenticated;
grant update (
  title,
  short_description,
  problem_statement,
  proposed_solution,
  objectives,
  expected_outcomes,
  technologies,
  domain,
  timeline,
  milestones,
  required_skills,
  proposed_team,
  repository_url,
  supporting_documentation_url,
  visibility,
  proposed_project_lead,
  submission_rationale,
  status
) on public.project_proposals to authenticated;

create or replace function public.review_project_proposal(
  target_proposal_id uuid,
  decision text,
  decision_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  proposal public.project_proposals%rowtype;
  project_slug text;
  created_project_id uuid;
begin
  if actor_id is null or not public.has_permission('projects.manage') then
    raise exception 'Project-management permission is required'
      using errcode = '42501';
  end if;

  if decision is null or decision not in ('under_review', 'approved', 'rejected') then
    raise exception 'Invalid proposal decision'
      using errcode = '22023';
  end if;

  select * into proposal
  from public.project_proposals
  where id = target_proposal_id
  for update;

  if not found then
    raise exception 'Project proposal was not found'
      using errcode = '22023';
  end if;

  if decision = 'under_review' then
    if proposal.status <> 'submitted' then
      raise exception 'Only submitted proposals can enter review'
        using errcode = '22023';
    end if;

    update public.project_proposals
    set status = 'under_review',
        reviewed_by = actor_id,
        reviewed_at = now(),
        review_notes = null
    where id = target_proposal_id;
    return null;
  end if;

  if proposal.status <> 'under_review' then
    raise exception 'Proposal must be under review before it can be approved or rejected'
      using errcode = '22023';
  end if;

  if decision = 'rejected' and length(trim(coalesce(decision_notes, ''))) = 0 then
    raise exception 'A reason is required when rejecting a proposal'
      using errcode = '22023';
  end if;

  if decision = 'approved' then
    project_slug := left(
      coalesce(
        nullif(trim(both '-' from regexp_replace(lower(proposal.title), '[^a-z0-9]+', '-', 'g')), ''),
        'project'
      ),
      80
    ) || '-' || left(replace(proposal.id::text, '-', ''), 8);

    insert into public.projects (
      slug,
      title,
      summary,
      description,
      category,
      technologies,
      status,
      visibility,
      source,
      repository_url,
      docs_url
    ) values (
      project_slug,
      proposal.title,
      proposal.short_description,
      'Problem statement' || E'\n' || proposal.problem_statement
        || E'\n\nProposed solution' || E'\n' || proposal.proposed_solution
        || E'\n\nObjectives' || E'\n' || array_to_string(proposal.objectives, E'\n')
        || E'\n\nExpected outcomes' || E'\n' || proposal.expected_outcomes
        || E'\n\nTimeline' || E'\n' || proposal.timeline
        || E'\n\nMilestones' || E'\n' || array_to_string(proposal.milestones, E'\n')
        || E'\n\nRequired skills' || E'\n' || array_to_string(proposal.required_skills, E'\n'),
      proposal.domain,
      proposal.technologies,
      'planning',
      proposal.visibility,
      'approved_external',
      proposal.repository_url,
      proposal.supporting_documentation_url
    )
    returning id into created_project_id;

    update public.project_proposals
    set status = 'approved',
        reviewed_by = actor_id,
        reviewed_at = now(),
        review_notes = nullif(trim(decision_notes), ''),
        project_id = created_project_id
    where id = target_proposal_id;

    return created_project_id;
  end if;

  update public.project_proposals
  set status = 'rejected',
      reviewed_by = actor_id,
      reviewed_at = now(),
      review_notes = trim(decision_notes)
  where id = target_proposal_id;

  return null;
end;
$$;

revoke execute on function public.review_project_proposal(uuid, text, text) from public, anon;
grant execute on function public.review_project_proposal(uuid, text, text) to authenticated;
