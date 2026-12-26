-- Days follow the viewer's own time zone instead of UTC, and one day can be read hour by hour.
-- `_tz` defaults to UTC, so an app that doesn't send it keeps working as before.
begin;

drop function public.klout_insight_segments(uuid, date, integer, boolean, boolean);
CREATE OR REPLACE FUNCTION public.klout_insight_segments(_site_id uuid, _day date, _span integer, _money boolean, _up boolean, _tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
  span int := case when _span = 7 then 7 else 1 end;
  first date;
  windows int;
begin
  perform klout_assert_can_read_sites(array[_site_id]);
  select (min(started_at) at time zone _tz)::date into first from klout_sessions where site_id = _site_id;
  windows := least(28 / span, (_day - span + 1 - first) / span);
  if first is null or windows < 1 then return '[]'; end if;
  with rows as (
    select (_day - (s.started_at at time zone _tz)::date) / span as w, s.visitor_id as who, 1::bigint as amount,
           s.source, s.country, s.device, s.landing_path
    from klout_sessions s
    where not _money and s.site_id = _site_id
      and s.started_at >= ((_day - span * (windows + 1) + 1)::timestamp at time zone _tz)
      and s.started_at < ((_day + 1)::timestamp at time zone _tz)
    union all
    select (_day - (p.occurred_at at time zone _tz)::date) / span, null, p.amount_minor,
           coalesce(p.last_source, s.source), s.country, s.device, coalesce(p.landing_path, s.landing_path)
    from klout_purchases p left join klout_sessions s on s.id = p.session_id
    where _money and p.site_id = _site_id
      and p.occurred_at >= ((_day - span * (windows + 1) + 1)::timestamp at time zone _tz)
      and p.occurred_at < ((_day + 1)::timestamp at time zone _tz)
  ),
  parts as (
    select v.dimension, v.key, r.w, r.who, r.amount from rows r cross join lateral (values
      ('utm_source', coalesce(r.source, 'direct')), ('country', coalesce(r.country, '(unknown)')),
      ('device', coalesce(r.device, '(unknown)')), ('page', coalesce(r.landing_path, '/'))
    ) v(dimension, key)
  ),
  each as (
    select dimension, key, w, case when _money then sum(amount) else count(distinct who) end as n
    from parts group by 1, 2, 3
  ),
  compared as (
    select dimension, key, coalesce(sum(n) filter (where w = 0), 0)::float as value,
           coalesce(sum(n) filter (where w > 0), 0)::float / windows as usual
    from each group by 1, 2
  ),
  best as (
    select distinct on (dimension) * from compared
    where case when _up then value > usual else value < usual end
    order by dimension, abs(value - usual) desc, key
  )
  select coalesce(jsonb_agg(to_jsonb(best) order by abs(value - usual) desc), '[]') into result from best;
  return result;
end $function$;

revoke all on function public.klout_insight_segments(uuid, date, integer, boolean, boolean, text) from public, anon;
grant execute on function public.klout_insight_segments(uuid, date, integer, boolean, boolean, text) to authenticated, service_role;

drop function public.klout_insight_series(uuid[], integer);
CREATE OR REPLACE FUNCTION public.klout_insight_series(_site_ids uuid[], _days integer DEFAULT 90, _tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
  today date := (now() at time zone _tz)::date;
  span int := least(greatest(_days, 1), 120);
begin
  perform klout_assert_can_read_sites(_site_ids);
  with first as (
    select site_id, greatest((min(started_at) at time zone _tz)::date, today - span + 1) as day
    from klout_sessions where site_id = any(_site_ids) group by site_id
  ),
  seen as (
    select distinct s.site_id, s.visitor_id, (s.started_at at time zone _tz)::date as day
    from klout_sessions s
    where s.site_id = any(_site_ids) and s.started_at >= ((today - span - 6)::timestamp at time zone _tz)
  ),
  daily as (select site_id, day, count(*)::int as n from seen group by 1, 2),
  weekly as (
    select site_id, day + g as day, count(distinct visitor_id)::int as n
    from seen cross join generate_series(0, 6) g group by 1, 2
  ),
  money as (
    select site_id, (occurred_at at time zone _tz)::date as day, sum(amount_minor)::bigint as n
    from klout_purchases
    where site_id = any(_site_ids) and occurred_at >= ((today - span)::timestamp at time zone _tz)
    group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('siteId', t.site_id, 'days', t.days)), '[]') into result from (
    select f.site_id, jsonb_agg(jsonb_build_object('day', d::date, 'visitors', coalesce(a.n, 0),
      'week', coalesce(w.n, 0), 'revenueMinor', coalesce(m.n, 0)) order by d) as days
    from first f
    cross join generate_series(f.day::timestamp, today::timestamp, interval '1 day') d
    left join daily a on a.site_id = f.site_id and a.day = d::date
    left join weekly w on w.site_id = f.site_id and w.day = d::date
    left join money m on m.site_id = f.site_id and m.day = d::date
    group by f.site_id
  ) t;
  return result;
end $function$;

revoke all on function public.klout_insight_series(uuid[], integer, text) from public, anon;
grant execute on function public.klout_insight_series(uuid[], integer, text) to authenticated, service_role;

drop function public.klout_mentions_daily(uuid[], timestamp with time zone, timestamp with time zone);
CREATE OR REPLACE FUNCTION public.klout_mentions_daily(_site_ids uuid[], _from timestamp with time zone, _to timestamp with time zone, _tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with posts as (
    select distinct on (m.tweet_id) m.tweet_id, m.author_handle, m.author_avatar, m.views, (m.posted_at at time zone _tz)::date as day
    from klout_mentions m
    where m.site_id in (select s from unnest(_site_ids) s where klout_can_read_site(s))
      and m.posted_at >= _from and m.posted_at <= _to
  ), ranked as (
    select *, row_number() over (partition by day order by (author_avatar is null), views desc, tweet_id) as n from posts
  )
  select coalesce(jsonb_agg(d order by d.day), '[]') from (
    select day, count(*)::int as count,
           coalesce(jsonb_agg(author_avatar order by n) filter (where n <= 2 and author_avatar is not null), '[]') as avatars
    from ranked group by day
  ) d;
$function$;

revoke all on function public.klout_mentions_daily(uuid[], timestamp with time zone, timestamp with time zone, text) from public, anon;
grant execute on function public.klout_mentions_daily(uuid[], timestamp with time zone, timestamp with time zone, text) to authenticated, service_role;

drop function public.klout_mentions_list(uuid[], date, integer);
CREATE OR REPLACE FUNCTION public.klout_mentions_list(_site_ids uuid[], _day date, _limit integer, _tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(p order by p.views desc, p.id desc), '[]') from (
    select * from (
      select distinct on (m.tweet_id) m.tweet_id::text as id, m.posted_at, m.author_name as name, m.author_handle as handle,
             m.author_avatar as avatar, m.body, m.likes, m.replies, m.reposts, m.views
      from klout_mentions m
      where m.site_id in (select s from unnest(_site_ids) s where klout_can_read_site(s))
        and m.posted_at >= (_day::timestamp at time zone _tz) and m.posted_at < ((_day + 1)::timestamp at time zone _tz)
    ) u order by u.views desc, u.id desc limit least(greatest(_limit, 1), 100)
  ) p;
$function$;

revoke all on function public.klout_mentions_list(uuid[], date, integer, text) from public, anon;
grant execute on function public.klout_mentions_list(uuid[], date, integer, text) to authenticated, service_role;

drop function public.klout_portfolio_daily(uuid[], date, date);
CREATE OR REPLACE FUNCTION public.klout_portfolio_daily(_site_ids uuid[], _from date, _to date, _tz text DEFAULT 'UTC'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
begin
  perform public.klout_assert_can_read_sites(_site_ids);

  with days as (
    select generate_series(_from, _to, interval '1 day')::date as day
  ),
  grid as (
    select s.id as site_id, d.day
    from public.klout_sites s cross join days d
    where s.id = any(_site_ids)
  ),
  sess as (
    select site_id,
           (started_at at time zone _tz)::date as day,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews,
           count(*) filter (where view_count <= 1)::int as bounced,
           coalesce(sum(duration_seconds), 0)::bigint as duration
    from public.klout_sessions
    where site_id = any(_site_ids)
      and started_at >= (_from::timestamp at time zone _tz) and started_at < ((_to + 1)::timestamp at time zone _tz)
    group by 1, 2
  ),
  pur as (
    select site_id,
           (occurred_at at time zone _tz)::date as day,
           coalesce(sum(amount_minor), 0)::bigint as revenue,
           count(*)::int as purchases,
           count(distinct coalesce(customer_id::text, visitor_id::text))::int as payers
    from public.klout_purchases
    where site_id = any(_site_ids)
      and occurred_at >= (_from::timestamp at time zone _tz) and occurred_at < ((_to + 1)::timestamp at time zone _tz)
    group by 1, 2
  ),
  gl as (
    select e.site_id,
           (e.occurred_at at time zone _tz)::date as day,
           count(*)::int as goals
    from public.klout_events e
    where e.site_id = any(_site_ids)
      and e.occurred_at >= (_from::timestamp at time zone _tz) and e.occurred_at < ((_to + 1)::timestamp at time zone _tz)
      and public.klout_event_matches_goal(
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

revoke all on function public.klout_portfolio_daily(uuid[], date, date, text) from public, anon;
grant execute on function public.klout_portfolio_daily(uuid[], date, date, text) to authenticated, service_role;

-- Same shape as klout_portfolio_daily, with an hour like 2026-12-26T14 as the day.
create or replace function public.klout_portfolio_hourly(_site_ids uuid[], _from timestamptz, _to timestamptz, _tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  result jsonb;
begin
  perform klout_assert_can_read_sites(_site_ids);
  if _to - _from > interval '3 days' then raise exception 'too many hours'; end if;
  with grid as (
    select s.id as site_id, h from klout_sites s
    cross join generate_series(date_trunc('hour', _from at time zone _tz), date_trunc('hour', _to at time zone _tz), interval '1 hour') h
    where s.id = any(_site_ids)
  ),
  sess as (
    select site_id, date_trunc('hour', started_at at time zone _tz) as h, count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions, coalesce(sum(view_count), 0)::int as pageviews,
           count(*) filter (where view_count <= 1)::int as bounced, coalesce(sum(duration_seconds), 0)::bigint as duration
    from klout_sessions
    where site_id = any(_site_ids) and started_at >= _from and started_at <= _to group by 1, 2
  ),
  pur as (
    select site_id, date_trunc('hour', occurred_at at time zone _tz) as h, coalesce(sum(amount_minor), 0)::bigint as revenue,
           count(*)::int as purchases, count(distinct coalesce(customer_id::text, visitor_id::text))::int as payers
    from klout_purchases
    where site_id = any(_site_ids) and occurred_at >= _from and occurred_at <= _to group by 1, 2
  ),
  gl as (
    select e.site_id, date_trunc('hour', e.occurred_at at time zone _tz) as h, count(*)::int as goals
    from klout_events e
    where e.site_id = any(_site_ids) and e.occurred_at >= _from and e.occurred_at <= _to
      and klout_event_matches_goal(e.site_id, coalesce(e.name, ''), coalesce(e.path, '')) group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('siteId', t.site_id, 'series', t.series)), '[]') into result from (
    select g.site_id, jsonb_agg(jsonb_build_object(
      'day', to_char(g.h, 'YYYY-MM-DD"T"HH24'), 'visitors', coalesce(s.visitors, 0), 'sessions', coalesce(s.sessions, 0),
      'pageviews', coalesce(s.pageviews, 0), 'bounced', coalesce(s.bounced, 0), 'durationSeconds', coalesce(s.duration, 0),
      'revenueMinor', coalesce(p.revenue, 0), 'purchases', coalesce(p.purchases, 0), 'payers', coalesce(p.payers, 0),
      'goals', coalesce(l.goals, 0)) order by g.h) as series
    from grid g
    left join sess s on s.site_id = g.site_id and s.h = g.h
    left join pur p on p.site_id = g.site_id and p.h = g.h
    left join gl l on l.site_id = g.site_id and l.h = g.h
    group by g.site_id
  ) t;
  return result;
end $function$;

revoke all on function public.klout_portfolio_hourly(uuid[], timestamptz, timestamptz, text) from public, anon;
grant execute on function public.klout_portfolio_hourly(uuid[], timestamptz, timestamptz, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
