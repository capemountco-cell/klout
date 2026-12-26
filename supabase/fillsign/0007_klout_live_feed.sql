-- The Live feed is for people: leave out page-speed readings and time-on-page pings,
-- which also pushed real visits off the end of the list.
CREATE OR REPLACE FUNCTION public.klout_stats_live(_site_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
  since5 timestamptz := now() - interval '5 minutes';
  since30 timestamptz := now() - interval '30 minutes';
begin
  perform public.klout_assert_can_read_sites(_site_ids);

  select jsonb_build_object(
    'activeVisitors', (select count(distinct visitor_id) from public.klout_events where site_id = any(_site_ids) and occurred_at >= since5),
    'activeSessions', (select count(*) from public.klout_sessions where site_id = any(_site_ids) and last_activity_at >= since5),
    'views5', (select count(*) from public.klout_events where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since5),
    'events5', (select count(*) from public.klout_events where site_id = any(_site_ids) and occurred_at >= since5),
    'goals5', (select count(*) from public.klout_events e where e.site_id = any(_site_ids) and e.occurred_at >= since5 and public.klout_event_matches_goal(e.site_id, e.name, e.path)),
    'purchaseCount', (select count(*) from public.klout_purchases where site_id = any(_site_ids) and occurred_at >= since30),
    'revenueMinor', (select coalesce(sum(amount_minor), 0)::bigint from public.klout_purchases where site_id = any(_site_ids) and occurred_at >= since30),
    'currency', (select currency from public.klout_purchases where site_id = any(_site_ids) order by occurred_at desc limit 1),
    'series', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select date_trunc('minute', occurred_at) as bucket, count(*)::int as views
        from public.klout_events
        where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since30
        group by 1 order by 1
      ) t),
    'pages', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(path, '/') as key, count(*)::int as count
        from public.klout_events
        where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'referrers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(nullif(regexp_replace(coalesce(referrer, ''), '^https?://(www\.)?([^/]+).*$', '\2'), ''), '(direct)') as key,
               count(*)::int as count
        from public.klout_sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(campaign, '(none)') as key, count(*)::int as count
        from public.klout_sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'countries', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(country, '(unknown)') as key, count(*)::int as count
        from public.klout_sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'devices', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(device, '(unknown)') as key, count(*)::int as count
        from public.klout_sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'feed', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select type, coalesce(name, path, type) as label, occurred_at as at
        from public.klout_events
        where site_id = any(_site_ids) and occurred_at >= since30
          and type not in ('vital', 'engagement')
        order by occurred_at desc limit 25
      ) t)
  ) into result;

  return result;
end;
$function$;
