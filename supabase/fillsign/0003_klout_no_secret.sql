-- Everything the app server used the secret key for, as narrow functions it can
-- call with the public key. Each one checks its own authority (a site key, a
-- revenue secret, a share token or site membership) before touching data, so
-- no key that bypasses row-level security ever has to leave Supabase.

-- ---------------------------------------------------------------- helpers

create or replace function public.klout_norm_host(_v text)
returns text language sql immutable set search_path = public as $$
  select nullif(
    regexp_replace(
      regexp_replace(
        regexp_replace(lower(btrim(coalesce(_v, ''))), '^[a-z][a-z0-9+.-]*://', ''),
        '[/?#:].*$', ''),
      '^www\.|\.$', '', 'g'),
    '');
$$;

-- Internal: one diagnostic row. Not callable by clients directly.
create or replace function public.klout_write_log(_site_id uuid, _l jsonb)
returns void language sql security definer set search_path = public as $$
  insert into klout_ingest_log (
    site_id, accepted, is_diagnostic, status, event_type, path, error_category,
    detail, hostname, tracker_version, bot_name, country, referrer_host, browser, os
  ) values (
    _site_id,
    coalesce((_l->>'accepted')::boolean, false),
    coalesce((_l->>'is_diagnostic')::boolean, false),
    coalesce((_l->>'status')::int, 0),
    _l->>'event_type', left(_l->>'path', 256), _l->>'error_category',
    left(_l->>'detail', 160), left(_l->>'hostname', 200), left(_l->>'tracker_version', 20),
    _l->>'bot_name', _l->>'country', left(_l->>'referrer_host', 200), _l->>'browser', _l->>'os'
  );
$$;
revoke execute on function public.klout_write_log(uuid, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------- collection

-- Explain a request that failed before it could be trusted (bad payload,
-- rate limit). Only writes when the key belongs to a site.
create or replace function public.klout_log_for_key(_key text, _l jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_site uuid;
begin
  select site_id into v_site from klout_tracking_keys where public_key = _key;
  if v_site is not null then perform klout_write_log(v_site, _l); end if;
end;
$$;

-- The whole collector decision: key, revocation, allowed hosts, diagnostic
-- pings, bots, then the atomic ingest. `_host` is the request's Origin (or
-- page) hostname; `_l` carries the log context; `_bot` names automation.
create or replace function public.klout_collect(
  _key text, _host text, _diag boolean, _bot text, _e jsonb, _l jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k record;
  v_host text := klout_norm_host(_host);
  v_ok boolean;
  v_self text;
begin
  select t.site_id, t.revoked_at, s.workspace_id, s.allowed_hosts, s.domain
    into k
  from klout_tracking_keys t join klout_sites s on s.id = t.site_id
  where t.public_key = _key;

  if not found then
    return jsonb_build_object('status', 404, 'error', 'unknown key');
  end if;
  if k.revoked_at is not null then
    perform klout_write_log(k.site_id, _l || jsonb_build_object(
      'status', 404, 'error_category', 'invalid_site_key', 'detail', 'This tracking key has been revoked.'));
    return jsonb_build_object('status', 404, 'error', 'unknown key');
  end if;

  -- an empty allow-list accepts everything (surfaced in the UI); otherwise the
  -- host must equal an entry or be a subdomain of one, ignoring www.
  v_ok := coalesce(array_length(k.allowed_hosts, 1), 0) = 0 or (
    v_host is not null and exists (
      select 1 from unnest(k.allowed_hosts) a
      where klout_norm_host(a) is not null
        and (v_host = klout_norm_host(a) or v_host like '%.' || klout_norm_host(a))
    ));
  if not v_ok then
    perform klout_write_log(k.site_id, _l || jsonb_build_object(
      'status', 403, 'is_diagnostic', coalesce(_diag, false), 'error_category', 'domain_mismatch',
      'detail', 'Events came from ' || coalesce(_l->>'hostname', 'an unknown host')
        || '. Allowed: ' || coalesce(nullif(array_to_string(k.allowed_hosts, ', '), ''), '(none configured)')));
    return jsonb_build_object('status', 403, 'error', 'host not allowed');
  end if;

  if coalesce(_diag, false) then
    perform klout_write_log(k.site_id, _l || jsonb_build_object(
      'accepted', true, 'status', 200, 'is_diagnostic', true,
      'detail', 'Synthetic test event — excluded from all analytics.'));
    return jsonb_build_object('status', 200, 'ok', true, 'diagnostic', true);
  end if;

  if _bot is not null then
    perform klout_write_log(k.site_id, _l || jsonb_build_object(
      'status', 200, 'error_category', 'bot_filtered', 'bot_name', _bot,
      'detail', _bot || ' — excluded from analytics.'));
    return jsonb_build_object('status', 200, 'ok', true, 'filtered', 'bot');
  end if;

  -- a referral from the site's own domain is internal navigation, not a source
  v_self := klout_norm_host(k.domain);
  if _e->>'medium' = 'referral' and v_self is not null
     and (_e->>'source' = v_self or _e->>'source' like '%.' || v_self) then
    _e := _e || jsonb_build_object('source', 'direct', 'medium', 'none', 'campaign', null, 'term', null, 'content', null);
  end if;

  return jsonb_build_object('status', 200) || klout_ingest(k.site_id, k.workspace_id, _e);
end;
$$;

-- ---------------------------------------------------------------- revenue

-- Server-to-server purchase. Authorised by the site's revenue secret, which
-- is compared by hash and never stored in clear.
create or replace function public.klout_record_purchase(_key text, _secret text, _p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k record;
  v_currency text := upper(_p->>'currency');
  v_amount bigint := (_p->>'amount_minor')::bigint;
  v_visitor uuid;
  v_customer uuid;
  v_session uuid;
  v_existing uuid;
  v_purchase uuid;
  vis record;
  v_direct boolean;
begin
  select t.site_id, t.secret_hash, t.revoked_at, s.workspace_id
    into k
  from klout_tracking_keys t join klout_sites s on s.id = t.site_id
  where t.public_key = _key;
  if not found or k.revoked_at is not null or k.secret_hash is null then
    return jsonb_build_object('status', 404, 'error', 'unknown key');
  end if;
  if encode(sha256(convert_to(coalesce(_secret, ''), 'UTF8')), 'hex') <> k.secret_hash then
    return jsonb_build_object('status', 401, 'error', 'invalid secret');
  end if;

  select id into v_existing from klout_purchases
  where site_id = k.site_id and external_order_id = _p->>'order_id';
  if v_existing is not null then
    return jsonb_build_object('status', 200, 'ok', true, 'duplicate', true, 'purchaseId', v_existing);
  end if;

  if nullif(_p->>'anon_id', '') is not null then
    select id into v_visitor from klout_visitors where site_id = k.site_id and anon_id = _p->>'anon_id';
  end if;

  if nullif(_p->>'external_customer_id', '') is not null then
    insert into klout_customers as c (site_id, external_id, visitor_id, currency, ltv_minor)
    values (k.site_id, _p->>'external_customer_id', v_visitor, v_currency, v_amount)
    on conflict (site_id, external_id) do update
      set visitor_id = coalesce(excluded.visitor_id, c.visitor_id),
          ltv_minor = c.ltv_minor + excluded.ltv_minor
    returning c.id, coalesce(v_visitor, c.visitor_id) into v_customer, v_visitor;
  end if;

  if v_visitor is not null then
    select * into vis from klout_visitors where id = v_visitor;
    v_direct := lower(coalesce(vis.last_source, 'direct')) = 'direct';
    select id into v_session from klout_sessions
    where visitor_id = v_visitor order by started_at desc limit 1;
  end if;

  insert into klout_purchases (
    site_id, customer_id, visitor_id, session_id, external_order_id, amount_minor, currency, occurred_at,
    first_source, first_medium, first_campaign, last_source, last_medium, last_campaign, landing_path
  ) values (
    k.site_id, v_customer, v_visitor, v_session, _p->>'order_id', v_amount, v_currency,
    coalesce((_p->>'occurred_at')::timestamptz, now()),
    vis.first_source, vis.first_medium, vis.first_campaign,
    -- last non-direct: a direct visit never claims the sale
    case when v_direct then vis.first_source else vis.last_source end,
    case when v_direct then vis.first_medium else vis.last_medium end,
    case when v_direct then vis.first_campaign else vis.last_campaign end,
    coalesce(vis.last_landing_path, vis.first_landing_path)
  )
  on conflict (site_id, external_order_id) do nothing
  returning id into v_purchase;

  if v_purchase is null then
    return jsonb_build_object('status', 200, 'ok', true, 'duplicate', true);
  end if;

  insert into klout_usage_counters (workspace_id, period_month, event_count, purchase_count)
  values (k.workspace_id, date_trunc('month', now() at time zone 'utc')::date, 0, 1)
  on conflict (workspace_id, period_month) do update
    set purchase_count = klout_usage_counters.purchase_count + 1, updated_at = now();

  return jsonb_build_object('status', 200, 'ok', true, 'purchaseId', v_purchase);
end;
$$;

-- ----------------------------------------------------------- site owners

create or replace function public.klout_create_tracking_key(
  _site_id uuid, _public_key text, _secret_hash text, _secret_hint text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not klout_can_write_site(_site_id) then raise exception 'not authorized for this site'; end if;
  insert into klout_tracking_keys (site_id, public_key, secret_hash, secret_hint)
  values (_site_id, _public_key, _secret_hash, _secret_hint);
end;
$$;

create or replace function public.klout_rotate_revenue_secret(
  _site_id uuid, _secret_hash text, _secret_hint text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not klout_can_write_site(_site_id) then raise exception 'not authorized for this site'; end if;
  update klout_tracking_keys set secret_hash = _secret_hash, secret_hint = _secret_hint
  where site_id = _site_id and revoked_at is null;
end;
$$;

create or replace function public.klout_save_diagnostic(_site_id uuid, _d jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not klout_can_read_site(_site_id) then raise exception 'not authorized for this site'; end if;
  insert into klout_site_diagnostics as d (
    site_id, last_check_at, checked_url, script_found, key_found, http_status,
    error_category, detail, observed_hostname, tracker_version
  ) values (
    _site_id, now(), _d->>'checked_url',
    coalesce((_d->>'script_found')::boolean, false), coalesce((_d->>'key_found')::boolean, false),
    (_d->>'http_status')::int, _d->>'error_category', left(_d->>'detail', 160),
    _d->>'observed_hostname', _d->>'tracker_version'
  )
  on conflict (site_id) do update set
    last_check_at = excluded.last_check_at, checked_url = excluded.checked_url,
    script_found = excluded.script_found, key_found = excluded.key_found,
    http_status = excluded.http_status, error_category = excluded.error_category,
    detail = excluded.detail, observed_hostname = excluded.observed_hostname,
    tracker_version = excluded.tracker_version;
end;
$$;

create or replace function public.klout_log_for_site(_site_id uuid, _l jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not klout_can_read_site(_site_id) then raise exception 'not authorized for this site'; end if;
  perform klout_write_log(_site_id, _l);
end;
$$;

-- ---------------------------------------------------------- shared links

-- A share link's data, authorised by the token's hash. The window comes from
-- the stored share, never from the caller, and only the columns the summary
-- needs are returned.
create or replace function public.klout_share_data(_token_hash text, _need_revenue boolean, _need_sessions boolean, _need_live boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r klout_shared_dashboards%rowtype;
  v_from timestamptz;
  v_to timestamptz := now();
  v_days int;
begin
  select * into r from klout_shared_dashboards where token_hash = _token_hash;
  if not found or r.revoked_at is not null or (r.expires_at is not null and r.expires_at <= now()) then
    return null;
  end if;

  if r.range_kind = 'fixed' and r.from_at is not null and r.to_at is not null then
    v_from := r.from_at; v_to := r.to_at;
  else
    v_days := case r.range_id when '24h' then 1 when '7d' then 7 when '30d' then 30
      when '90d' then 90 else 30 end;
    v_from := v_to - make_interval(days => v_days);
  end if;

  update klout_shared_dashboards
    set access_count = access_count + 1, last_accessed_at = now()
  where id = r.id;

  return jsonb_build_object(
    'share', to_jsonb(r) - 'token_hash' - 'created_by',
    'site', (select jsonb_build_object('name', name, 'domain', domain, 'currency', currency) from klout_sites where id = r.site_id),
    'from', v_from, 'to', v_to,
    'purchases', case when _need_revenue then coalesce((
      select jsonb_agg(jsonb_build_object(
        'amount_minor', amount_minor, 'currency', currency, 'occurred_at', occurred_at, 'site_id', site_id,
        'customer_id', customer_id, 'visitor_id', visitor_id))
      from klout_purchases where site_id = r.site_id and occurred_at between v_from and v_to), '[]'::jsonb)
      else '[]'::jsonb end,
    'sessions', case when _need_sessions then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'site_id', site_id, 'visitor_id', visitor_id, 'started_at', started_at,
        'view_count', view_count, 'duration_seconds', duration_seconds))
      from klout_sessions where site_id = r.site_id and started_at between v_from and v_to), '[]'::jsonb)
      else '[]'::jsonb end,
    'live', case when _need_live then (
      select count(distinct visitor_id) from klout_events
      where site_id = r.site_id and occurred_at >= now() - interval '5 minutes') else 0 end
  );
end;
$$;

-- ------------------------------------------------------------------ grants

revoke execute on function public.klout_log_for_key(text, jsonb) from public;
revoke execute on function public.klout_collect(text, text, boolean, text, jsonb, jsonb) from public;
revoke execute on function public.klout_record_purchase(text, text, jsonb) from public;
revoke execute on function public.klout_share_data(text, boolean, boolean, boolean) from public;
revoke execute on function public.klout_create_tracking_key(uuid, text, text, text) from public, anon;
revoke execute on function public.klout_rotate_revenue_secret(uuid, text, text) from public, anon;
revoke execute on function public.klout_save_diagnostic(uuid, jsonb) from public, anon;
revoke execute on function public.klout_log_for_site(uuid, jsonb) from public, anon;

grant execute on function public.klout_log_for_key(text, jsonb) to anon, authenticated;
grant execute on function public.klout_collect(text, text, boolean, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.klout_record_purchase(text, text, jsonb) to anon, authenticated;
grant execute on function public.klout_share_data(text, boolean, boolean, boolean) to anon, authenticated;
grant execute on function public.klout_create_tracking_key(uuid, text, text, text) to authenticated;
grant execute on function public.klout_rotate_revenue_secret(uuid, text, text) to authenticated;
grant execute on function public.klout_save_diagnostic(uuid, jsonb) to authenticated;
grant execute on function public.klout_log_for_site(uuid, jsonb) to authenticated;
