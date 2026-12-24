-- What the app's insights are worked out from. The forecast itself is plain
-- statistics in the app (ios/Klout/Core/Insights.swift); no AI is involved.

-- One row per UTC day since the site's first visit, at most `_days` of them.
-- `week` is how many different people came in the 7 days up to that day.
create or replace function public.klout_insight_series(_site_ids uuid[], _days int default 90)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  today date := (now() at time zone 'UTC')::date;
  span int := least(greatest(_days, 1), 120);
begin
  perform klout_assert_can_read_sites(_site_ids);
  with first as (
    select site_id, greatest((min(started_at) at time zone 'UTC')::date, today - span + 1) as day
    from klout_sessions where site_id = any(_site_ids) group by site_id
  ),
  seen as (
    select distinct s.site_id, s.visitor_id, (s.started_at at time zone 'UTC')::date as day
    from klout_sessions s
    where s.site_id = any(_site_ids) and s.started_at >= ((today - span - 6)::timestamp at time zone 'UTC')
  ),
  daily as (select site_id, day, count(*)::int as n from seen group by 1, 2),
  weekly as (
    select site_id, day + g as day, count(distinct visitor_id)::int as n
    from seen cross join generate_series(0, 6) g group by 1, 2
  ),
  money as (
    select site_id, (occurred_at at time zone 'UTC')::date as day, sum(amount_minor)::bigint as n
    from klout_purchases
    where site_id = any(_site_ids) and occurred_at >= ((today - span)::timestamp at time zone 'UTC')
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
end $$;

-- Where a jump or drop came from: for each source, country, device and first
-- page, that day (or the 7 days up to it) next to its average over the windows
-- of the same length in the 28 days before. The biggest mover of each kind.
create or replace function public.klout_insight_segments(_site_id uuid, _day date, _span int, _money boolean, _up boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  span int := case when _span = 7 then 7 else 1 end;
  first date;
  windows int;
begin
  perform klout_assert_can_read_sites(array[_site_id]);
  select (min(started_at) at time zone 'UTC')::date into first from klout_sessions where site_id = _site_id;
  windows := least(28 / span, (_day - span + 1 - first) / span);
  if first is null or windows < 1 then return '[]'; end if;
  with rows as (
    select (_day - (s.started_at at time zone 'UTC')::date) / span as w, s.visitor_id as who, 1::bigint as amount,
           s.source, s.country, s.device, s.landing_path
    from klout_sessions s
    where not _money and s.site_id = _site_id
      and s.started_at >= ((_day - span * (windows + 1) + 1)::timestamp at time zone 'UTC')
      and s.started_at < ((_day + 1)::timestamp at time zone 'UTC')
    union all
    select (_day - (p.occurred_at at time zone 'UTC')::date) / span, null, p.amount_minor,
           coalesce(p.last_source, s.source), s.country, s.device, coalesce(p.landing_path, s.landing_path)
    from klout_purchases p left join klout_sessions s on s.id = p.session_id
    where _money and p.site_id = _site_id
      and p.occurred_at >= ((_day - span * (windows + 1) + 1)::timestamp at time zone 'UTC')
      and p.occurred_at < ((_day + 1)::timestamp at time zone 'UTC')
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
end $$;

revoke execute on function public.klout_insight_series(uuid[], int), public.klout_insight_segments(uuid, date, int, boolean, boolean) from public, anon;
grant execute on function public.klout_insight_series(uuid[], int), public.klout_insight_segments(uuid, date, int, boolean, boolean) to authenticated;
