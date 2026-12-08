alter table public.issues
  add column if not exists github_status text,
  add column if not exists github_status_category text,
  add column if not exists github_status_checked_at timestamptz;

comment on column public.issues.github_status is
  'Exact GitHub issue Status field value. Null means GitHub did not provide a status.';
comment on column public.issues.github_status_category is
  'GitHub status category supplied with the issue Status field; not inferred from issue open/closed state.';
comment on column public.issues.github_status_checked_at is
  'Time the latest GitHub status value, including an explicitly missing status, was read.';
