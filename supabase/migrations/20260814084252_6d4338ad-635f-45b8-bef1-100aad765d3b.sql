alter table public.sessions
  add column if not exists browser text,
  add column if not exists os text,
  add column if not exists viewport text,
  add column if not exists exit_path text,
  add column if not exists is_returning boolean not null default false,
  add column if not exists engaged_seconds integer not null default 0;

alter table public.visitors
  add column if not exists browser text,
  add column if not exists os text,
  add column if not exists viewport text,
  add column if not exists session_count integer not null default 0;

alter table public.events
  add column if not exists title text,
  add column if not exists duration_seconds integer;

create index if not exists events_site_time_idx on public.events (site_id, occurred_at desc);
create index if not exists events_site_type_time_idx on public.events (site_id, type, occurred_at desc);
create index if not exists sessions_site_started_idx on public.sessions (site_id, started_at desc);
create index if not exists sessions_site_activity_idx on public.sessions (site_id, last_activity_at desc);
create index if not exists purchases_site_time_idx on public.purchases (site_id, occurred_at desc);
create index if not exists visitors_site_lastseen_idx on public.visitors (site_id, last_seen_at desc);

create or replace function public.assert_can_read_sites(_site_ids uuid[])
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare sid uuid;
begin
  if _site_ids is null or array_length(_site_ids, 1) is null then
    raise exception 'no sites selected';
  end if;
  foreach sid in array _site_ids loop
    if not public.can_read_site(sid) then
      raise exception 'not authorized for this site';
    end if;
  end loop;
end;
$$;

create or replace function public.traffic_channel(_source text, _medium text)
returns text
language sql
immutable
as $$
  select case
    when _source is null or lower(_source) in ('direct', '') then 'Direct'
    when lower(coalesce(_medium, '')) in ('cpc', 'ppc', 'paid', 'paidsearch', 'paid_search') then 'Paid search'
    when lower(coalesce(_medium, '')) = 'email' then 'Email'
    when lower(_source) ~ '(google|bing|duckduckgo|yahoo|ecosia|baidu)' then 'Organic search'
    when lower(_source) ~ '(facebook|instagram|twitter|x\.com|linkedin|tiktok|pinterest|reddit|youtube|threads)' then 'Social'
    when lower(coalesce(_medium, '')) = 'referral' then 'Referral'
    else 'Other'
  end;
$$;

create or replace function public.event_matches_goal(_site_id uuid, _name text, _path text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
    from public.goals g
    join public.goal_rules r on r.goal_id = g.id
    where g.site_id = _site_id
      and (
        (r.match_type = 'event' and _name is not null and (
          (r.operator = 'equals' and _name = r.value)
          or (r.operator = 'contains' and _name like '%' || r.value || '%')
          or (r.operator = 'starts_with' and _name like r.value || '%')
        ))
        or (r.match_type <> 'event' and _path is not null and (
          (r.operator = 'equals' and _path = r.value)
          or (r.operator = 'contains' and _path like '%' || r.value || '%')
          or (r.operator = 'starts_with' and _path like r.value || '%')
        ))
      )
  );
$$;

create or replace function public.stats_totals(
  _site_ids uuid[],
  _from timestamptz,
  _to timestamptz,
  _exclude_bounces boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare result jsonb;
begin
  perform public.assert_can_read_sites(_site_ids);

  with s as (
    select *
    from public.sessions
    where site_id = any(_site_ids)
      and started_at >= _from
      and started_at <= _to
      and (not _exclude_bounces or view_count > 1)
  )
  select jsonb_build_object(
    'visitors', (select count(distinct visitor_id) from s),
    'sessions', (select count(*) from s),
    'pageviews', (select coalesce(sum(view_count), 0) from s),
    'bouncedSessions', (select count(*) from s where view_count <= 1),
    'avgDurationSeconds', (select coalesce(avg(duration_seconds), 0)::float from s),
    'medianDurationSeconds', (select coalesce(percentile_cont(0.5) within group (order by duration_seconds::float), 0) from s),
    'pagesPerVisit', (select case when count(*) > 0 then sum(view_count)::float / count(*) else 0 end from s),
    'newVisitors', (select count(distinct visitor_id) from s where not is_returning),
    'returningVisitors', (select count(distinct visitor_id) from s where is_returning),
    'uniqueDevices', (select count(*) from (select distinct visitor_id, coalesce(device, 'unknown') d from s) x),
    'activeSessions', (select count(*) from public.sessions where site_id = any(_site_ids) and last_activity_at >= now() - interval '5 minutes'),
    'goalCompletions', (select count(*) from public.events e where e.site_id = any(_site_ids) and e.occurred_at >= _from and e.occurred_at <= _to and public.event_matches_goal(e.site_id, e.name, e.path)),
    'lastEventAt', (select max(occurred_at) from public.events where site_id = any(_site_ids)),
    'jsErrors', (select count(*) from public.events where site_id = any(_site_ids) and type = 'error' and occurred_at >= _from and occurred_at <= _to),
    'vitals', (select coalesce(jsonb_object_agg(name, round(v::numeric, 2)), '{}'::jsonb) from (
        select name, avg((props->>'value')::float) v
        from public.events
        where site_id = any(_site_ids) and type = 'vital' and occurred_at >= _from and occurred_at <= _to
          and name is not null and (props->>'value') is not null
        group by name
      ) t)
  ) into result;

  return result;
end;
$$;

create or replace function public.stats_timeseries(
  _site_ids uuid[],
  _from timestamptz,
  _to timestamptz,
  _granularity text default 'day'
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  result jsonb;
  g text;
begin
  perform public.assert_can_read_sites(_site_ids);
  g := case when _granularity in ('hour', 'day', 'month') then _granularity else 'day' end;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
  from (
    select date_trunc(g, started_at) as bucket,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews
    from public.sessions
    where site_id = any(_site_ids) and started_at >= _from and started_at <= _to
    group by 1
    order by 1
  ) t;

  return result;
end;
$$;

create or replace function public.stats_breakdown(
  _site_ids uuid[],
  _from timestamptz,
  _to timestamptz,
  _dimension text,
  _limit int default 12
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  result jsonb;
  expr text;
begin
  perform public.assert_can_read_sites(_site_ids);

  if _dimension = 'page' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
    from (
      select coalesce(path, '/') as key,
             count(distinct visitor_id)::int as visitors,
             count(distinct session_id)::int as sessions,
             count(*)::int as pageviews,
             0::float as "bounceRate",
             0::float as "avgDuration"
      from public.events
      where site_id = any(_site_ids) and type = 'pageview'
        and occurred_at >= _from and occurred_at <= _to
      group by 1
      order by 4 desc
      limit _limit
    ) t;
    return result;
  end if;

  if _dimension = 'goal_event' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
    from (
      select coalesce(name, path, 'event') as key,
             count(distinct visitor_id)::int as visitors,
             count(distinct session_id)::int as sessions,
             count(*)::int as pageviews,
             0::float as "bounceRate",
             0::float as "avgDuration"
      from public.events e
      where site_id = any(_site_ids)
        and occurred_at >= _from and occurred_at <= _to
        and public.event_matches_goal(e.site_id, e.name, e.path)
      group by 1
      order by 4 desc
      limit _limit
    ) t;
    return result;
  end if;

  if _dimension = 'error' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
    from (
      select coalesce(nullif(props->>'message', ''), name, 'error') as key,
             count(distinct visitor_id)::int as visitors,
             count(distinct session_id)::int as sessions,
             count(*)::int as pageviews,
             0::float as "bounceRate",
             0::float as "avgDuration"
      from public.events
      where site_id = any(_site_ids) and type = 'error'
        and occurred_at >= _from and occurred_at <= _to
      group by 1
      order by 4 desc
      limit _limit
    ) t;
    return result;
  end if;

  expr := case _dimension
    when 'entry' then 'coalesce(landing_path, ''/'')'
    when 'exit' then 'coalesce(exit_path, landing_path, ''/'')'
    when 'referrer' then 'coalesce(nullif(regexp_replace(coalesce(referrer, ''''), ''^https?://(www\.)?([^/]+).*$'', ''\2''), ''''), ''(direct)'')'
    when 'channel' then 'public.traffic_channel(source, medium)'
    when 'utm_source' then 'coalesce(source, ''direct'')'
    when 'utm_medium' then 'coalesce(medium, ''none'')'
    when 'utm_campaign' then 'coalesce(campaign, ''(none)'')'
    when 'country' then 'coalesce(country, ''(unknown)'')'
    when 'device' then 'coalesce(device, ''(unknown)'')'
    when 'browser' then 'coalesce(browser, ''(unknown)'')'
    when 'os' then 'coalesce(os, ''(unknown)'')'
    when 'viewport' then 'coalesce(viewport, ''(unknown)'')'
    when 'visitor_type' then 'case when is_returning then ''Returning'' else ''New'' end'
    else null
  end;

  if expr is null then
    return '[]'::jsonb;
  end if;

  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select %s as key,
             count(distinct visitor_id)::int as visitors,
             count(*)::int as sessions,
             coalesce(sum(view_count), 0)::int as pageviews,
             (count(*) filter (where view_count <= 1))::float / greatest(count(*), 1) as "bounceRate",
             coalesce(avg(duration_seconds), 0)::float as "avgDuration"
      from public.sessions
      where site_id = any($1) and started_at >= $2 and started_at <= $3
      group by 1
      order by 3 desc
      limit $4
    ) t
  $f$, expr)
  into result
  using _site_ids, _from, _to, _limit;

  return result;
end;
$$;

create or replace function public.stats_live(_site_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  result jsonb;
  since5 timestamptz := now() - interval '5 minutes';
  since30 timestamptz := now() - interval '30 minutes';
begin
  perform public.assert_can_read_sites(_site_ids);

  select jsonb_build_object(
    'activeVisitors', (select count(distinct visitor_id) from public.events where site_id = any(_site_ids) and occurred_at >= since5),
    'activeSessions', (select count(*) from public.sessions where site_id = any(_site_ids) and last_activity_at >= since5),
    'views5', (select count(*) from public.events where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since5),
    'events5', (select count(*) from public.events where site_id = any(_site_ids) and occurred_at >= since5),
    'goals5', (select count(*) from public.events e where e.site_id = any(_site_ids) and e.occurred_at >= since5 and public.event_matches_goal(e.site_id, e.name, e.path)),
    'purchaseCount', (select count(*) from public.purchases where site_id = any(_site_ids) and occurred_at >= since30),
    'revenueMinor', (select coalesce(sum(amount_minor), 0)::bigint from public.purchases where site_id = any(_site_ids) and occurred_at >= since30),
    'currency', (select currency from public.purchases where site_id = any(_site_ids) order by occurred_at desc limit 1),
    'series', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select date_trunc('minute', occurred_at) as bucket, count(*)::int as views
        from public.events
        where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since30
        group by 1 order by 1
      ) t),
    'pages', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(path, '/') as key, count(*)::int as count
        from public.events
        where site_id = any(_site_ids) and type = 'pageview' and occurred_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'referrers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(nullif(regexp_replace(coalesce(referrer, ''), '^https?://(www\.)?([^/]+).*$', '\2'), ''), '(direct)') as key,
               count(*)::int as count
        from public.sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(campaign, '(none)') as key, count(*)::int as count
        from public.sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'countries', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(country, '(unknown)') as key, count(*)::int as count
        from public.sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'devices', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select coalesce(device, '(unknown)') as key, count(*)::int as count
        from public.sessions
        where site_id = any(_site_ids) and last_activity_at >= since5
        group by 1 order by 2 desc limit 8
      ) t),
    'feed', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select type, coalesce(name, path, type) as label, occurred_at as at
        from public.events
        where site_id = any(_site_ids) and occurred_at >= since30
        order by occurred_at desc limit 25
      ) t)
  ) into result;

  return result;
end;
$$;

grant execute on function public.stats_totals(uuid[], timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.stats_timeseries(uuid[], timestamptz, timestamptz, text) to authenticated;
grant execute on function public.stats_breakdown(uuid[], timestamptz, timestamptz, text, int) to authenticated;
grant execute on function public.stats_live(uuid[]) to authenticated;
grant execute on function public.event_matches_goal(uuid, text, text) to authenticated;
grant execute on function public.traffic_channel(text, text) to authenticated;