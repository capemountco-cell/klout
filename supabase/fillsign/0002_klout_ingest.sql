-- Ingestion in one round trip.
--
-- The collector used to make ~10 sequential requests per event (key lookup,
-- visitor read, visitor write, session read, session write, event insert,
-- session counter compare-and-swap with retries, log, site touch, usage
-- read+write). Every one was a chance to time out or race, and a burst of
-- traffic multiplied them. This function does the same work atomically.

alter table public.klout_ingest_log
  add column if not exists bot_name text,
  add column if not exists country text,
  add column if not exists referrer_host text,
  add column if not exists browser text,
  add column if not exists os text;

create index if not exists klout_ingest_log_site_category_time_idx
  on public.klout_ingest_log (site_id, error_category, occurred_at desc);

create or replace function public.klout_ingest(_site_id uuid, _workspace_id uuid, _e jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  now_ts timestamptz := now();
  v_path text := left(coalesce(nullif(_e->>'path', ''), '/'), 512);
  v_type text := _e->>'type';
  v_source text := coalesce(nullif(_e->>'source', ''), 'direct');
  v_direct boolean := lower(coalesce(nullif(_e->>'source', ''), 'direct')) = 'direct';
  v_view int := case when _e->>'type' = 'pageview' then 1 else 0 end;
  v_engaged int := case when _e->>'type' = 'engagement' then coalesce((_e->>'duration')::int, 0) else 0 end;
  v_visitor uuid;
  v_new boolean;
  v_skey text := _e->>'sid';
  v_session uuid;
  v_last timestamptz;
  v_event uuid;
  v_period date := date_trunc('month', now_ts at time zone 'utc')::date;
begin
  -- visitor: first touch on insert; a direct visit never overwrites a known source
  insert into klout_visitors as v (
    site_id, anon_id, first_seen_at, last_seen_at,
    first_source, first_medium, first_campaign, first_term, first_content,
    first_referrer, first_landing_path, first_touch_at,
    last_source, last_medium, last_campaign, last_term, last_content,
    last_referrer, last_landing_path, last_touch_at,
    device, browser, os, viewport, country
  ) values (
    _site_id, _e->>'vid', now_ts, now_ts,
    v_source, _e->>'medium', _e->>'campaign', _e->>'term', _e->>'content',
    _e->>'referrer', v_path, now_ts,
    v_source, _e->>'medium', _e->>'campaign', _e->>'term', _e->>'content',
    _e->>'referrer', v_path, now_ts,
    _e->>'device', _e->>'browser', _e->>'os', _e->>'viewport', _e->>'country'
  )
  on conflict (site_id, anon_id) do update set
    last_seen_at = now_ts,
    viewport = excluded.viewport,
    browser = coalesce(v.browser, excluded.browser),
    os = coalesce(v.os, excluded.os),
    country = coalesce(v.country, excluded.country),
    last_source   = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_source   else v.last_source end,
    last_medium   = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_medium   else v.last_medium end,
    last_campaign = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_campaign else v.last_campaign end,
    last_term     = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_term     else v.last_term end,
    last_content  = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_content  else v.last_content end,
    last_referrer = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_referrer else v.last_referrer end,
    last_landing_path = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then excluded.last_landing_path else v.last_landing_path end,
    last_touch_at = case when not v_direct or lower(coalesce(v.last_source, 'direct')) = 'direct' then now_ts else v.last_touch_at end
  returning v.id, (xmax = 0) into v_visitor, v_new;

  -- session: a key idle past 30 minutes rotates to a key stable for the window
  select s.last_activity_at into v_last
  from klout_sessions s where s.site_id = _site_id and s.session_key = v_skey;
  if v_last is not null and now_ts - v_last > interval '30 minutes' then
    v_skey := v_skey || '-' || floor(extract(epoch from now_ts) * 1000 / 1800000)::bigint;
  end if;

  insert into klout_sessions (
    site_id, visitor_id, session_key, started_at, last_activity_at,
    landing_path, exit_path, referrer, source, medium, campaign, term, content,
    device, browser, os, viewport, country, is_returning, view_count, engaged_seconds
  ) values (
    _site_id, v_visitor, v_skey, now_ts, now_ts,
    v_path, v_path, _e->>'referrer', v_source, _e->>'medium', _e->>'campaign', _e->>'term', _e->>'content',
    _e->>'device', _e->>'browser', _e->>'os', _e->>'viewport', _e->>'country',
    coalesce((_e->>'returning')::boolean, not v_new), 0, 0
  )
  on conflict (site_id, session_key) do nothing;
  select s.id into v_session from klout_sessions s where s.site_id = _site_id and s.session_key = v_skey;

  if v_type = 'identify' and nullif(_e->>'external_id', '') is not null then
    insert into klout_customers (site_id, external_id, visitor_id)
    values (_site_id, _e->>'external_id', v_visitor)
    on conflict (site_id, external_id) do update set visitor_id = excluded.visitor_id;
  end if;

  insert into klout_events (
    site_id, visitor_id, session_id, type, name, path, title, duration_seconds,
    referrer, props, idempotency_key, occurred_at
  ) values (
    _site_id, v_visitor, v_session, v_type, _e->>'name', v_path, _e->>'title',
    (_e->>'duration')::int, _e->>'referrer', coalesce(_e->'props', '{}'::jsonb), _e->>'eid', now_ts
  )
  on conflict (site_id, idempotency_key) do nothing
  returning id into v_event;

  if v_event is null then
    insert into klout_ingest_log (site_id, accepted, status, event_type, path, error_category, detail, hostname, tracker_version)
    values (_site_id, false, 409, v_type, v_path, 'duplicate_event', 'Same event id already stored; ignored safely.', _e->>'hostname', _e->>'version');
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  -- counters move only for new events, and atomically: no lost increments
  update klout_sessions s set
    last_activity_at = now_ts,
    exit_path = v_path,
    duration_seconds = greatest(0, extract(epoch from now_ts - s.started_at)::int),
    view_count = s.view_count + v_view,
    engaged_seconds = coalesce(s.engaged_seconds, 0) + v_engaged
  where s.id = v_session;

  update klout_sites set last_event_at = now_ts where id = _site_id;

  if v_type in ('pageview', 'custom', 'identify', 'share') then
    insert into klout_usage_counters (workspace_id, period_month, event_count, purchase_count)
    values (_workspace_id, v_period, 1, 0)
    on conflict (workspace_id, period_month) do update
      set event_count = klout_usage_counters.event_count + 1, updated_at = now_ts;
  end if;

  insert into klout_ingest_log (site_id, accepted, status, event_type, path, hostname, tracker_version, country, browser, os, referrer_host)
  values (_site_id, true, 200, v_type, v_path, _e->>'hostname', _e->>'version', _e->>'country', _e->>'browser', _e->>'os', _e->>'referrer_host');

  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;

revoke execute on function public.klout_ingest(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.klout_ingest(uuid, uuid, jsonb) to service_role;
