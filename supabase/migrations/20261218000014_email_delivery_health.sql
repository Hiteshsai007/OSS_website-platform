-- Production observability (issue #36): email delivery monitoring counters for
-- the platform health endpoint. Read-only, service-role only.

create or replace function public.email_delivery_health()
returns table (state text, total bigint, last_24h bigint)
language sql stable security definer set search_path = '' as $$
  select d.state::text,
         count(*)::bigint as total,
         count(*) filter (where d.created_at > clock_timestamp() - interval '24 hours')::bigint as last_24h
  from public.email_deliveries d
  where auth.role() = 'service_role'
  group by d.state::text
  order by d.state::text;
$$;
revoke all on function public.email_delivery_health() from public, anon, authenticated;
grant execute on function public.email_delivery_health() to service_role;
