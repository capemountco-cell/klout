-- Each site's own visitors in one call, for the site cards on the overview.
-- Adding up daily visitors would count a returning person every day.
create or replace function public.klout_site_visitors(_site_ids uuid[], _from timestamptz, _to timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('siteId', t.site_id, 'visitors', t.n)), '[]') from (
    select site_id, count(distinct visitor_id)::int as n from klout_sessions
    where site_id in (select s from unnest(_site_ids) s where klout_can_read_site(s))
      and started_at >= _from and started_at <= _to
    group by site_id
  ) t;
$$;
revoke execute on function public.klout_site_visitors(uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.klout_site_visitors(uuid[], timestamptz, timestamptz) to authenticated;
