create or replace function public.portfolio_overview(_site_ids uuid[])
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

  select coalesce(jsonb_agg(to_jsonb(t) order by t."visitors30" desc), '[]'::jsonb) into result
  from (
    select
      s.id as "siteId",
      (select count(distinct x.visitor_id)::int from public.sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "visitors30",
      (select count(*)::int from public.sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "sessions30",
      (select coalesce(sum(x.view_count), 0)::int from public.sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "pageviews30",
      (select coalesce(sum(p.amount_minor), 0)::bigint from public.purchases p
        where p.site_id = s.id and p.occurred_at >= now() - interval '30 days') as "revenueMinor30",
      (select p.currency from public.purchases p
        where p.site_id = s.id order by p.occurred_at desc limit 1) as currency,
      (select count(distinct e.visitor_id)::int from public.events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '5 minutes') as "liveVisitors",
      (select count(*)::int from public.events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '30 days') as "events30",
      (select max(e.occurred_at) from public.events e where e.site_id = s.id) as "lastEventAt",
      -- Expected visitors in a 5-minute window: median of the same weekday+hour
      -- across each of the previous four weeks, spread over the hour's 12 buckets.
      coalesce((
        select percentile_cont(0.5) within group (order by w.c)
        from (
          select (
            select count(distinct e.visitor_id)
            from public.events e
            where e.site_id = s.id
              and e.occurred_at >= date_trunc('hour', now()) - (g.n || ' weeks')::interval
              and e.occurred_at <  date_trunc('hour', now()) - (g.n || ' weeks')::interval + interval '1 hour'
          ) as c
          from generate_series(1, 4) as g(n)
        ) w
      ), 0)::float / 12.0 as "expectedLive",
      (
        select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb)
        from (
          select
            g.day::date as day,
            (select count(distinct x.visitor_id)::int from public.sessions x
              where x.site_id = s.id
                and x.started_at >= g.day and x.started_at < g.day + interval '1 day') as visitors,
            (select coalesce(sum(x.view_count), 0)::int from public.sessions x
              where x.site_id = s.id
                and x.started_at >= g.day and x.started_at < g.day + interval '1 day') as pageviews,
            (select coalesce(sum(p.amount_minor), 0)::bigint from public.purchases p
              where p.site_id = s.id
                and p.occurred_at >= g.day and p.occurred_at < g.day + interval '1 day') as "revenueMinor"
          from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') as g(day)
        ) d
      ) as series
    from public.sites s
    where s.id = any(_site_ids)
  ) t;

  return result;
end;
$function$;

revoke all on function public.portfolio_overview(uuid[]) from public, anon;
grant execute on function public.portfolio_overview(uuid[]) to authenticated;