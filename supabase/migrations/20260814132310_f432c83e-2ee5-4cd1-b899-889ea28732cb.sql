create or replace function public.portfolio_daily(_site_ids uuid[], _from date, _to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  result jsonb;
begin
  perform public.assert_can_read_sites(_site_ids);

  with days as (
    select generate_series(_from, _to, interval '1 day')::date as day
  ),
  grid as (
    select s.id as site_id, d.day
    from public.sites s cross join days d
    where s.id = any(_site_ids)
  ),
  sess as (
    select site_id,
           (started_at at time zone 'UTC')::date as day,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews,
           count(*) filter (where view_count <= 1)::int as bounced,
           coalesce(sum(duration_seconds), 0)::bigint as duration
    from public.sessions
    where site_id = any(_site_ids)
      and started_at >= _from and started_at < (_to + 1)
    group by 1, 2
  ),
  pur as (
    select site_id,
           (occurred_at at time zone 'UTC')::date as day,
           coalesce(sum(amount_minor), 0)::bigint as revenue,
           count(*)::int as purchases,
           count(distinct coalesce(customer_id::text, visitor_id::text))::int as payers
    from public.purchases
    where site_id = any(_site_ids)
      and occurred_at >= _from and occurred_at < (_to + 1)
    group by 1, 2
  ),
  gl as (
    select e.site_id,
           (e.occurred_at at time zone 'UTC')::date as day,
           count(*)::int as goals
    from public.events e
    where e.site_id = any(_site_ids)
      and e.occurred_at >= _from and e.occurred_at < (_to + 1)
      and public.event_matches_goal(
            _name => coalesce(e.name, ''),
            _path => coalesce(e.path, ''),
            _site_id => e.site_id)
    group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('siteId', t.site_id, 'series', t.series)), '[]'::jsonb)
  into result
  from (
    select g.site_id,
           jsonb_agg(jsonb_build_object(
             'day', g.day,
             'visitors', coalesce(se.visitors, 0),
             'sessions', coalesce(se.sessions, 0),
             'pageviews', coalesce(se.pageviews, 0),
             'bounced', coalesce(se.bounced, 0),
             'durationSeconds', coalesce(se.duration, 0),
             'revenueMinor', coalesce(p.revenue, 0),
             'purchases', coalesce(p.purchases, 0),
             'payers', coalesce(p.payers, 0),
             'goals', coalesce(gg.goals, 0)
           ) order by g.day) as series
    from grid g
    left join sess se on se.site_id = g.site_id and se.day = g.day
    left join pur p on p.site_id = g.site_id and p.day = g.day
    left join gl gg on gg.site_id = g.site_id and gg.day = g.day
    group by g.site_id
  ) t;

  return result;
end;
$function$;

revoke all on function public.portfolio_daily(uuid[], date, date) from public, anon;
grant execute on function public.portfolio_daily(uuid[], date, date) to authenticated;