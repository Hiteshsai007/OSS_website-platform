# Global Search Architecture & Performance

Issue #30 expands project full-text search into a visibility-aware PostgreSQL full-text search
system across all available public and authorized club modules (`supabase/migrations/20261204000002_global_search.sql`).

## Indexed content & weights

All searchable tables use the `'simple'` text-search configuration so technical identifiers
(`Next.js`, `PostgreSQL`, `pgTAP`, repository names, usernames) match accurately without
lossy English stemming.

| Entity type | Table | Indexed columns (weight) | GIN index |
|---|---|---|---|
| `project` | `public.projects` | `title` (A), `summary`/`category`/`technologies` (B), `description` (C) | `projects_search_document_idx` |
| `repository` | `public.github_repositories` | `name`/`full_name` (A), `description`/`language` (B) | `github_repositories_search_document_idx` |
| `issue` | `public.github_work_items` | `title` (A), `labels` (B), `author_login` (C) | `github_work_items_search_document_idx` |
| `event` | `public.events` | `title` (A), `summary`/`location` (B), `description`/`format` (C) | `events_search_document_idx` |
| `discussion` | `public.project_discussion_channels` | `title` (A), `description` (B) | `project_discussion_channels_search_document_idx` |
| `discussion` | `public.project_discussion_posts` | `body_markdown` (B) | `project_discussion_posts_search_document_idx` |
| `contributor` | `public.profiles` | `display_name`/`username` (A), `bio` (B) | `profiles_search_document_idx` |

- `github_repositories`, `events`, `project_discussion_channels`, `project_discussion_posts`,
  and `profiles` use PostgreSQL `GENERATED ALWAYS AS (...) STORED` `tsvector` columns so indexes
  stay synchronized without firing row audit or `updated_at` triggers.
- `projects` and `github_work_items` maintain `search_document` via `BEFORE INSERT OR UPDATE`
  triggers because `array_to_string(text[], ...)` is not immutable.
- Any `learning_resources` / `learning-resources` category is explicitly excluded in both
  `public.search_platform` and `lib/search-schema.ts`.

## Visibility & RLS matrix

Both `public.search_platform` and `public.search_platform_facets` run as `SECURITY DEFINER`
with `set search_path = ''` and explicit visibility predicates matching each table's RLS
policies (`auth.role()`, `auth.uid()`, `public.is_active_member`, `public.is_project_member`,
`public.has_permission`, `public.can_access_project_tasks`). Using `SECURITY DEFINER` is
necessary in PostgreSQL because `tsvector @@ tsquery` (`ts_match_vq`) is not marked
`LEAKPROOF`, so PostgreSQL refuses to push `@@` predicates into GIN indexes behind RLS
security barriers for `anon`/`authenticated` roles. Running the visibility checks explicitly
inside the `SECURITY DEFINER` RPCs preserves strict row-level visibility while keeping all
seven GIN indexes eligible for PostgreSQL's planner as tables grow (small tables may still
use sequential or B-tree scans when the cost planner estimates them to be cheaper).

| Caller role | Projects | Repositories & GitHub issues | Events | Discussions | Contributor profiles |
|---|---|---|---|---|---|
| Anonymous (`anon`) | `visibility = 'public'` | Linked to visible public projects, `not is_private`, `removed_at is null`, `item_type = 'issue'`, `not is_deleted` | `status = 'published'` | None (table not queried) | `account_status = 'active'` and `profile_visibility = 'public'` |
| Registered non-member | `public`, `registered` | Linked to visible projects | `status = 'published'` | None | `account_status = 'active'` and `profile_visibility = 'public'` |
| Active club member | `public`, `registered` | Linked to visible projects | `status = 'published'` | None unless project member | `account_status = 'active'` and `profile_visibility in ('public', 'members')` |
| Active project member | Above + assigned `members` projects | Above + repos/issues of assigned projects | `status = 'published'` | Channels & posts where `can_access_project_tasks(project_id)` passes | Same as club member |

Private profiles (`profile_visibility = 'private'`), non-active accounts (`restricted`,
`suspended`, `deletion_pending`, `deleted`), draft/cancelled/completed events, private/removed
repositories, pull requests, and deleted issues never appear in global search for any role.

## Ranking, pagination, and performance measurement

- Results are ranked with `ts_rank_cd(search_document, websearch_to_tsquery('simple', query), 32)`
  (length-normalized cover density) and deterministically tie-broken by
  `updated_at desc nulls last, entity_type asc, entity_id asc`.
- `page_limit` is clamped to `1..50` (UI default `20`) and `page_offset` to `0..5000`.
- `supabase/tests/global_search.test.sql` verifies all seven GIN indexes, exact visibility
  across anonymous, registered, active club member, and active project member callers, ranking
  order, pagination counts, and `learning_resources` exclusion in CI (`Database` workflow).
- To capture `EXPLAIN (ANALYZE, BUFFERS)` query plans and timings against a local or staging
  PostgreSQL instance, run:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/db/measure-search-performance.sql
```

Target latency budget: `< 25 ms` execution time for `search_platform` and
`search_platform_facets` using GIN bitmap index scans on indexed datasets.
