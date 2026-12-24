
-- ============ core identity ============
create table public.klout_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  last_scope jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.klout_profiles to authenticated;
grant all on public.klout_profiles to service_role;
alter table public.klout_profiles enable row level security;
create policy "own profile" on public.klout_profiles for select to authenticated using (id = auth.uid());
create policy "own profile update" on public.klout_profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "own profile insert" on public.klout_profiles for insert to authenticated with check (id = auth.uid());

create table public.klout_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.klout_workspaces to authenticated;
grant all on public.klout_workspaces to service_role;

create table public.klout_workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'owner',
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
grant select, insert, update, delete on public.klout_workspace_members to authenticated;
grant all on public.klout_workspace_members to service_role;

create or replace function public.klout_is_workspace_member(_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.klout_workspace_members m
    where m.workspace_id = _workspace_id and m.user_id = auth.uid()
  ) or exists (
    select 1 from public.klout_workspaces w where w.id = _workspace_id and w.is_demo
  );
$$;

create or replace function public.klout_is_workspace_writer(_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.klout_workspace_members m
    where m.workspace_id = _workspace_id and m.user_id = auth.uid()
  );
$$;

alter table public.klout_workspaces enable row level security;
create policy "read workspaces" on public.klout_workspaces for select to authenticated using (public.klout_is_workspace_member(id));
create policy "update own workspaces" on public.klout_workspaces for update to authenticated using (public.klout_is_workspace_writer(id) and not is_demo) with check (not is_demo);
create policy "create workspaces" on public.klout_workspaces for insert to authenticated with check (owner_id = auth.uid() and not is_demo);

alter table public.klout_workspace_members enable row level security;
create policy "read members" on public.klout_workspace_members for select to authenticated using (user_id = auth.uid() or public.klout_is_workspace_writer(workspace_id));

-- ============ sites / tags ============
create table public.klout_sites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  name text not null,
  domain text,
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  allowed_hosts text[] not null default '{}',
  last_event_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.klout_sites (workspace_id);
grant select, insert, update, delete on public.klout_sites to authenticated;
grant all on public.klout_sites to service_role;
alter table public.klout_sites enable row level security;
create policy "read sites" on public.klout_sites for select to authenticated using (public.klout_is_workspace_member(workspace_id));
create policy "write sites" on public.klout_sites for insert to authenticated with check (public.klout_is_workspace_writer(workspace_id));
create policy "update sites" on public.klout_sites for update to authenticated using (public.klout_is_workspace_writer(workspace_id)) with check (public.klout_is_workspace_writer(workspace_id));
create policy "delete sites" on public.klout_sites for delete to authenticated using (public.klout_is_workspace_writer(workspace_id));

create or replace function public.klout_can_read_site(_site_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_sites s where s.id = _site_id and public.klout_is_workspace_member(s.workspace_id));
$$;
create or replace function public.klout_can_write_site(_site_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_sites s where s.id = _site_id and public.klout_is_workspace_writer(s.workspace_id));
$$;

create table public.klout_tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  name text not null,
  color text not null default 'neutral',
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
grant select, insert, update, delete on public.klout_tags to authenticated;
grant all on public.klout_tags to service_role;
alter table public.klout_tags enable row level security;
create policy "read tags" on public.klout_tags for select to authenticated using (public.klout_is_workspace_member(workspace_id));
create policy "write tags" on public.klout_tags for insert to authenticated with check (public.klout_is_workspace_writer(workspace_id));
create policy "update tags" on public.klout_tags for update to authenticated using (public.klout_is_workspace_writer(workspace_id)) with check (public.klout_is_workspace_writer(workspace_id));
create policy "delete tags" on public.klout_tags for delete to authenticated using (public.klout_is_workspace_writer(workspace_id));

create table public.klout_site_tags (
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  tag_id uuid not null references public.klout_tags(id) on delete cascade,
  primary key (site_id, tag_id)
);
grant select, insert, delete on public.klout_site_tags to authenticated;
grant all on public.klout_site_tags to service_role;
alter table public.klout_site_tags enable row level security;
create policy "read site_tags" on public.klout_site_tags for select to authenticated using (public.klout_can_read_site(site_id));
create policy "write site_tags" on public.klout_site_tags for insert to authenticated with check (public.klout_can_write_site(site_id));
create policy "delete site_tags" on public.klout_site_tags for delete to authenticated using (public.klout_can_write_site(site_id));

create table public.klout_tracking_keys (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  public_key text not null unique,
  secret_hash text,
  secret_hint text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
grant select on public.klout_tracking_keys to authenticated;
grant all on public.klout_tracking_keys to service_role;
alter table public.klout_tracking_keys enable row level security;
create policy "read tracking keys" on public.klout_tracking_keys for select to authenticated using (public.klout_can_read_site(site_id));

-- ============ analytics data ============
create table public.klout_visitors (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  anon_id text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  first_source text, first_medium text, first_campaign text, first_term text, first_content text,
  first_referrer text, first_landing_path text, first_touch_at timestamptz,
  last_source text, last_medium text, last_campaign text, last_term text, last_content text,
  last_referrer text, last_landing_path text, last_touch_at timestamptz,
  country text, device text,
  unique (site_id, anon_id)
);
create index on public.klout_visitors (site_id, last_seen_at);
grant select on public.klout_visitors to authenticated;
grant all on public.klout_visitors to service_role;
alter table public.klout_visitors enable row level security;
create policy "read visitors" on public.klout_visitors for select to authenticated using (public.klout_can_read_site(site_id));

create table public.klout_sessions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  visitor_id uuid not null references public.klout_visitors(id) on delete cascade,
  session_key text not null,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  landing_path text,
  referrer text,
  source text, medium text, campaign text, term text, content text,
  country text, device text,
  view_count integer not null default 0,
  duration_seconds integer not null default 0,
  unique (site_id, session_key)
);
create index on public.klout_sessions (site_id, started_at);
grant select on public.klout_sessions to authenticated;
grant all on public.klout_sessions to service_role;
alter table public.klout_sessions enable row level security;
create policy "read sessions" on public.klout_sessions for select to authenticated using (public.klout_can_read_site(site_id));

create table public.klout_events (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  visitor_id uuid references public.klout_visitors(id) on delete cascade,
  session_id uuid references public.klout_sessions(id) on delete cascade,
  type text not null,
  name text,
  path text,
  referrer text,
  props jsonb not null default '{}'::jsonb,
  idempotency_key text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (site_id, idempotency_key)
);
create index on public.klout_events (site_id, occurred_at);
create index on public.klout_events (session_id);
grant select on public.klout_events to authenticated;
grant all on public.klout_events to service_role;
alter table public.klout_events enable row level security;
create policy "read events" on public.klout_events for select to authenticated using (public.klout_can_read_site(site_id));

create table public.klout_customers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  external_id text not null,
  visitor_id uuid references public.klout_visitors(id) on delete set null,
  ltv_minor bigint not null default 0,
  currency text not null default 'USD',
  first_seen_at timestamptz not null default now(),
  unique (site_id, external_id)
);
grant select on public.klout_customers to authenticated;
grant all on public.klout_customers to service_role;
alter table public.klout_customers enable row level security;
create policy "read customers" on public.klout_customers for select to authenticated using (public.klout_can_read_site(site_id));

create table public.klout_purchases (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  customer_id uuid references public.klout_customers(id) on delete set null,
  visitor_id uuid references public.klout_visitors(id) on delete set null,
  session_id uuid references public.klout_sessions(id) on delete set null,
  external_order_id text not null,
  amount_minor bigint not null,
  currency text not null default 'USD',
  first_source text, first_medium text, first_campaign text,
  last_source text, last_medium text, last_campaign text,
  landing_path text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (site_id, external_order_id)
);
create index on public.klout_purchases (site_id, occurred_at);
grant select on public.klout_purchases to authenticated;
grant all on public.klout_purchases to service_role;
alter table public.klout_purchases enable row level security;
create policy "read purchases" on public.klout_purchases for select to authenticated using (public.klout_can_read_site(site_id));

-- ============ goals / funnels ============
create table public.klout_goals (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  name text not null,
  kind text not null default 'path',
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.klout_goals to authenticated;
grant all on public.klout_goals to service_role;
alter table public.klout_goals enable row level security;
create policy "read goals" on public.klout_goals for select to authenticated using (public.klout_can_read_site(site_id));
create policy "write goals" on public.klout_goals for insert to authenticated with check (public.klout_can_write_site(site_id));
create policy "update goals" on public.klout_goals for update to authenticated using (public.klout_can_write_site(site_id)) with check (public.klout_can_write_site(site_id));
create policy "delete goals" on public.klout_goals for delete to authenticated using (public.klout_can_write_site(site_id));

create table public.klout_goal_rules (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.klout_goals(id) on delete cascade,
  match_type text not null default 'path',
  operator text not null default 'equals',
  value text not null
);
grant select, insert, update, delete on public.klout_goal_rules to authenticated;
grant all on public.klout_goal_rules to service_role;
alter table public.klout_goal_rules enable row level security;
create or replace function public.klout_can_read_goal(_goal_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_goals g where g.id = _goal_id and public.klout_can_read_site(g.site_id));
$$;
create or replace function public.klout_can_write_goal(_goal_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_goals g where g.id = _goal_id and public.klout_can_write_site(g.site_id));
$$;
create policy "read goal rules" on public.klout_goal_rules for select to authenticated using (public.klout_can_read_goal(goal_id));
create policy "write goal rules" on public.klout_goal_rules for insert to authenticated with check (public.klout_can_write_goal(goal_id));
create policy "update goal rules" on public.klout_goal_rules for update to authenticated using (public.klout_can_write_goal(goal_id)) with check (public.klout_can_write_goal(goal_id));
create policy "delete goal rules" on public.klout_goal_rules for delete to authenticated using (public.klout_can_write_goal(goal_id));

create table public.klout_funnels (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.klout_funnels to authenticated;
grant all on public.klout_funnels to service_role;
alter table public.klout_funnels enable row level security;
create policy "read funnels" on public.klout_funnels for select to authenticated using (public.klout_can_read_site(site_id));
create policy "write funnels" on public.klout_funnels for insert to authenticated with check (public.klout_can_write_site(site_id));
create policy "update funnels" on public.klout_funnels for update to authenticated using (public.klout_can_write_site(site_id)) with check (public.klout_can_write_site(site_id));
create policy "delete funnels" on public.klout_funnels for delete to authenticated using (public.klout_can_write_site(site_id));

create table public.klout_funnel_steps (
  id uuid primary key default gen_random_uuid(),
  funnel_id uuid not null references public.klout_funnels(id) on delete cascade,
  position integer not null,
  kind text not null default 'path',
  value text not null,
  label text,
  unique (funnel_id, position)
);
grant select, insert, update, delete on public.klout_funnel_steps to authenticated;
grant all on public.klout_funnel_steps to service_role;
alter table public.klout_funnel_steps enable row level security;
create or replace function public.klout_can_read_funnel(_funnel_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_funnels f where f.id = _funnel_id and public.klout_can_read_site(f.site_id));
$$;
create or replace function public.klout_can_write_funnel(_funnel_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.klout_funnels f where f.id = _funnel_id and public.klout_can_write_site(f.site_id));
$$;
create policy "read funnel steps" on public.klout_funnel_steps for select to authenticated using (public.klout_can_read_funnel(funnel_id));
create policy "write funnel steps" on public.klout_funnel_steps for insert to authenticated with check (public.klout_can_write_funnel(funnel_id));
create policy "update funnel steps" on public.klout_funnel_steps for update to authenticated using (public.klout_can_write_funnel(funnel_id)) with check (public.klout_can_write_funnel(funnel_id));
create policy "delete funnel steps" on public.klout_funnel_steps for delete to authenticated using (public.klout_can_write_funnel(funnel_id));

create table public.klout_insights (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  kind text not null,
  title text not null,
  finding text not null,
  recommendation text not null,
  evidence jsonb not null default '{}'::jsonb,
  confidence text not null default 'medium',
  opportunity_minor bigint,
  sample_size integer,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now()
);
grant select on public.klout_insights to authenticated;
grant all on public.klout_insights to service_role;
alter table public.klout_insights enable row level security;
create policy "read insights" on public.klout_insights for select to authenticated using (public.klout_can_read_site(site_id));

create table public.klout_usage_counters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  period_month date not null,
  event_count bigint not null default 0,
  purchase_count bigint not null default 0,
  updated_at timestamptz not null default now(),
  unique (workspace_id, period_month)
);
grant select on public.klout_usage_counters to authenticated;
grant all on public.klout_usage_counters to service_role;
alter table public.klout_usage_counters enable row level security;
create policy "read usage" on public.klout_usage_counters for select to authenticated using (public.klout_is_workspace_member(workspace_id));

revoke execute on function public.klout_is_workspace_member(uuid) from public, anon;
revoke execute on function public.klout_is_workspace_writer(uuid) from public, anon;
revoke execute on function public.klout_can_read_site(uuid) from public, anon;
revoke execute on function public.klout_can_write_site(uuid) from public, anon;
revoke execute on function public.klout_can_read_goal(uuid) from public, anon;
revoke execute on function public.klout_can_write_goal(uuid) from public, anon;
revoke execute on function public.klout_can_read_funnel(uuid) from public, anon;
revoke execute on function public.klout_can_write_funnel(uuid) from public, anon;

CREATE POLICY "owners read their workspaces" ON public.klout_workspaces
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "owners join their workspace" ON public.klout_workspace_members
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.klout_workspaces w
      WHERE w.id = workspace_id AND w.owner_id = auth.uid()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.klout_workspaces TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.klout_workspace_members TO authenticated;
alter table public.klout_sessions
  add column if not exists browser text,
  add column if not exists os text,
  add column if not exists viewport text,
  add column if not exists exit_path text,
  add column if not exists is_returning boolean not null default false,
  add column if not exists engaged_seconds integer not null default 0;

alter table public.klout_visitors
  add column if not exists browser text,
  add column if not exists os text,
  add column if not exists viewport text,
  add column if not exists session_count integer not null default 0;

alter table public.klout_events
  add column if not exists title text,
  add column if not exists duration_seconds integer;

create index if not exists klout_events_site_time_idx on public.klout_events (site_id, occurred_at desc);
create index if not exists klout_events_site_type_time_idx on public.klout_events (site_id, type, occurred_at desc);
create index if not exists klout_sessions_site_started_idx on public.klout_sessions (site_id, started_at desc);
create index if not exists klout_sessions_site_activity_idx on public.klout_sessions (site_id, last_activity_at desc);
create index if not exists klout_purchases_site_time_idx on public.klout_purchases (site_id, occurred_at desc);
create index if not exists klout_visitors_site_lastseen_idx on public.klout_visitors (site_id, last_seen_at desc);

create or replace function public.klout_assert_can_read_sites(_site_ids uuid[])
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
    if not public.klout_can_read_site(sid) then
      raise exception 'not authorized for this site';
    end if;
  end loop;
end;
$$;

create or replace function public.klout_traffic_channel(_source text, _medium text)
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

create or replace function public.klout_event_matches_goal(_site_id uuid, _name text, _path text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
    from public.klout_goals g
    join public.klout_goal_rules r on r.goal_id = g.id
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

create or replace function public.klout_stats_totals(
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
  perform public.klout_assert_can_read_sites(_site_ids);

  with s as (
    select *
    from public.klout_sessions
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
    'activeSessions', (select count(*) from public.klout_sessions where site_id = any(_site_ids) and last_activity_at >= now() - interval '5 minutes'),
    'goalCompletions', (select count(*) from public.klout_events e where e.site_id = any(_site_ids) and e.occurred_at >= _from and e.occurred_at <= _to and public.klout_event_matches_goal(e.site_id, e.name, e.path)),
    'lastEventAt', (select max(occurred_at) from public.klout_events where site_id = any(_site_ids)),
    'jsErrors', (select count(*) from public.klout_events where site_id = any(_site_ids) and type = 'error' and occurred_at >= _from and occurred_at <= _to),
    'vitals', (select coalesce(jsonb_object_agg(name, round(v::numeric, 2)), '{}'::jsonb) from (
        select name, avg((props->>'value')::float) v
        from public.klout_events
        where site_id = any(_site_ids) and type = 'vital' and occurred_at >= _from and occurred_at <= _to
          and name is not null and (props->>'value') is not null
        group by name
      ) t)
  ) into result;

  return result;
end;
$$;

create or replace function public.klout_stats_timeseries(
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
  perform public.klout_assert_can_read_sites(_site_ids);
  g := case when _granularity in ('hour', 'day', 'month') then _granularity else 'day' end;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
  from (
    select date_trunc(g, started_at) as bucket,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews
    from public.klout_sessions
    where site_id = any(_site_ids) and started_at >= _from and started_at <= _to
    group by 1
    order by 1
  ) t;

  return result;
end;
$$;

create or replace function public.klout_stats_breakdown(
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
  perform public.klout_assert_can_read_sites(_site_ids);

  if _dimension = 'page' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
    from (
      select coalesce(path, '/') as key,
             count(distinct visitor_id)::int as visitors,
             count(distinct session_id)::int as sessions,
             count(*)::int as pageviews,
             0::float as "bounceRate",
             0::float as "avgDuration"
      from public.klout_events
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
      from public.klout_events e
      where site_id = any(_site_ids)
        and occurred_at >= _from and occurred_at <= _to
        and public.klout_event_matches_goal(e.site_id, e.name, e.path)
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
      from public.klout_events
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
    when 'channel' then 'public.klout_traffic_channel(source, medium)'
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
      from public.klout_sessions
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

create or replace function public.klout_stats_live(_site_ids uuid[])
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
        order by occurred_at desc limit 25
      ) t)
  ) into result;

  return result;
end;
$$;

grant execute on function public.klout_stats_totals(uuid[], timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.klout_stats_timeseries(uuid[], timestamptz, timestamptz, text) to authenticated;
grant execute on function public.klout_stats_breakdown(uuid[], timestamptz, timestamptz, text, int) to authenticated;
grant execute on function public.klout_stats_live(uuid[]) to authenticated;
grant execute on function public.klout_event_matches_goal(uuid, text, text) to authenticated;
grant execute on function public.klout_traffic_channel(text, text) to authenticated;
revoke execute on function public.klout_stats_totals(uuid[], timestamptz, timestamptz, boolean) from public, anon;
revoke execute on function public.klout_stats_timeseries(uuid[], timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.klout_stats_breakdown(uuid[], timestamptz, timestamptz, text, int) from public, anon;
revoke execute on function public.klout_stats_live(uuid[]) from public, anon;
revoke execute on function public.klout_event_matches_goal(uuid, text, text) from public, anon;
revoke execute on function public.klout_assert_can_read_sites(uuid[]) from public, anon;
revoke execute on function public.klout_traffic_channel(text, text) from public, anon;

grant execute on function public.klout_stats_totals(uuid[], timestamptz, timestamptz, boolean) to authenticated, service_role;
grant execute on function public.klout_stats_timeseries(uuid[], timestamptz, timestamptz, text) to authenticated, service_role;
grant execute on function public.klout_stats_breakdown(uuid[], timestamptz, timestamptz, text, int) to authenticated, service_role;
grant execute on function public.klout_stats_live(uuid[]) to authenticated, service_role;
grant execute on function public.klout_event_matches_goal(uuid, text, text) to authenticated, service_role;
grant execute on function public.klout_traffic_channel(text, text) to authenticated, service_role;
create or replace function public.klout_portfolio_overview(_site_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  result jsonb;
begin
  perform public.klout_assert_can_read_sites(_site_ids);

  select coalesce(jsonb_agg(to_jsonb(t) order by t."visitors30" desc), '[]'::jsonb) into result
  from (
    select
      s.id as "siteId",
      (select count(distinct x.visitor_id)::int from public.klout_sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "visitors30",
      (select count(*)::int from public.klout_sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "sessions30",
      (select coalesce(sum(x.view_count), 0)::int from public.klout_sessions x
        where x.site_id = s.id and x.started_at >= now() - interval '30 days') as "pageviews30",
      (select coalesce(sum(p.amount_minor), 0)::bigint from public.klout_purchases p
        where p.site_id = s.id and p.occurred_at >= now() - interval '30 days') as "revenueMinor30",
      (select p.currency from public.klout_purchases p
        where p.site_id = s.id order by p.occurred_at desc limit 1) as currency,
      (select count(distinct e.visitor_id)::int from public.klout_events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '5 minutes') as "liveVisitors",
      (select count(*)::int from public.klout_events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '30 days') as "events30",
      (select max(e.occurred_at) from public.klout_events e where e.site_id = s.id) as "lastEventAt",
      -- Expected visitors in a 5-minute window: median of the same weekday+hour
      -- across each of the previous four weeks, spread over the hour's 12 buckets.
      coalesce((
        select percentile_cont(0.5) within group (order by w.c)
        from (
          select (
            select count(distinct e.visitor_id)
            from public.klout_events e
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
            (select count(distinct x.visitor_id)::int from public.klout_sessions x
              where x.site_id = s.id
                and x.started_at >= g.day and x.started_at < g.day + interval '1 day') as visitors,
            (select coalesce(sum(x.view_count), 0)::int from public.klout_sessions x
              where x.site_id = s.id
                and x.started_at >= g.day and x.started_at < g.day + interval '1 day') as pageviews,
            (select coalesce(sum(p.amount_minor), 0)::bigint from public.klout_purchases p
              where p.site_id = s.id
                and p.occurred_at >= g.day and p.occurred_at < g.day + interval '1 day') as "revenueMinor"
          from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') as g(day)
        ) d
      ) as series
    from public.klout_sites s
    where s.id = any(_site_ids)
  ) t;

  return result;
end;
$function$;

revoke all on function public.klout_portfolio_overview(uuid[]) from public, anon;
grant execute on function public.klout_portfolio_overview(uuid[]) to authenticated;
create index if not exists klout_sessions_site_started_idx on public.klout_sessions (site_id, started_at desc);
create index if not exists klout_purchases_site_occurred_idx on public.klout_purchases (site_id, occurred_at desc);
create index if not exists klout_events_site_occurred_idx on public.klout_events (site_id, occurred_at desc);

create or replace function public.klout_portfolio_daily(_site_ids uuid[], _from date, _to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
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
           (started_at at time zone 'UTC')::date as day,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews,
           count(*) filter (where view_count <= 1)::int as bounced,
           coalesce(sum(duration_seconds), 0)::bigint as duration
    from public.klout_sessions
    where site_id = any(_site_ids)
      and started_at >= _from and started_at < (_to + 1)
    group by 1, 2
  ),
  pur as (
    select site_id,
           (occurred_at at time zone 'UTC')::date as day,
           coalesce(sum(amount_minor), 0)::bigint as revenue,
           count(*)::int as purchases,
           count(distinct coalesce(customer_id, visitor_id::text))::int as payers
    from public.klout_purchases
    where site_id = any(_site_ids)
      and occurred_at >= _from and occurred_at < (_to + 1)
    group by 1, 2
  ),
  gl as (
    select e.site_id,
           (e.occurred_at at time zone 'UTC')::date as day,
           count(*)::int as goals
    from public.klout_events e
    where e.site_id = any(_site_ids)
      and e.occurred_at >= _from and e.occurred_at < (_to + 1)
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

revoke all on function public.klout_portfolio_daily(uuid[], date, date) from public, anon;
grant execute on function public.klout_portfolio_daily(uuid[], date, date) to authenticated;

create or replace function public.klout_portfolio_overview(_site_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  result jsonb;
  daily jsonb;
begin
  perform public.klout_assert_can_read_sites(_site_ids);

  daily := public.klout_portfolio_daily(_site_ids, (current_date - 59), current_date);

  select coalesce(jsonb_agg(to_jsonb(t) order by t."siteId"), '[]'::jsonb) into result
  from (
    select
      s.id as "siteId",
      s.currency as currency,
      s.created_at as "createdAt",
      (select count(distinct e.visitor_id)::int from public.klout_events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '5 minutes') as "liveVisitors",
      (select count(*)::int from public.klout_events e
        where e.site_id = s.id and e.type = 'pageview'
          and e.occurred_at >= now() - interval '30 minutes') as "views30min",
      (select count(*)::int from public.klout_events e
        where e.site_id = s.id and e.occurred_at >= now() - interval '30 days') as "events30",
      (select max(e.occurred_at) from public.klout_events e where e.site_id = s.id) as "lastEventAt",
      coalesce((
        select percentile_cont(0.5) within group (order by w.c)
        from (
          select (
            select count(distinct e.visitor_id)
            from public.klout_events e
            where e.site_id = s.id
              and e.occurred_at >= date_trunc('hour', now()) - (g.n || ' weeks')::interval
              and e.occurred_at <  date_trunc('hour', now()) - (g.n || ' weeks')::interval + interval '1 hour'
          ) as c
          from generate_series(1, 4) as g(n)
        ) w
      ), 0)::float / 12.0 as "expectedLive",
      coalesce((
        select d->'series' from jsonb_array_elements(daily) d where d->>'siteId' = s.id::text
      ), '[]'::jsonb) as series
    from public.klout_sites s
    where s.id = any(_site_ids)
  ) t;

  return result;
end;
$function$;

revoke all on function public.klout_portfolio_overview(uuid[]) from public, anon;
grant execute on function public.klout_portfolio_overview(uuid[]) to authenticated;
create or replace function public.klout_portfolio_daily(_site_ids uuid[], _from date, _to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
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
           (started_at at time zone 'UTC')::date as day,
           count(distinct visitor_id)::int as visitors,
           count(*)::int as sessions,
           coalesce(sum(view_count), 0)::int as pageviews,
           count(*) filter (where view_count <= 1)::int as bounced,
           coalesce(sum(duration_seconds), 0)::bigint as duration
    from public.klout_sessions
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
    from public.klout_purchases
    where site_id = any(_site_ids)
      and occurred_at >= _from and occurred_at < (_to + 1)
    group by 1, 2
  ),
  gl as (
    select e.site_id,
           (e.occurred_at at time zone 'UTC')::date as day,
           count(*)::int as goals
    from public.klout_events e
    where e.site_id = any(_site_ids)
      and e.occurred_at >= _from and e.occurred_at < (_to + 1)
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

revoke all on function public.klout_portfolio_daily(uuid[], date, date) from public, anon;
grant execute on function public.klout_portfolio_daily(uuid[], date, date) to authenticated;
-- ingest log (diagnostics only, never used for analytics)
CREATE TABLE public.klout_ingest_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.klout_sites(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  accepted boolean NOT NULL,
  is_diagnostic boolean NOT NULL DEFAULT false,
  event_type text,
  path text,
  status integer NOT NULL,
  error_category text,
  detail text,
  hostname text,
  tracker_version text
);

CREATE INDEX klout_ingest_log_site_time_idx ON public.klout_ingest_log (site_id, occurred_at DESC);

GRANT SELECT ON public.klout_ingest_log TO authenticated;
GRANT ALL ON public.klout_ingest_log TO service_role;

ALTER TABLE public.klout_ingest_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read ingest log" ON public.klout_ingest_log
  FOR SELECT TO authenticated
  USING (public.klout_can_read_site(site_id));

-- latest installation check per site
CREATE TABLE public.klout_site_diagnostics (
  site_id uuid PRIMARY KEY REFERENCES public.klout_sites(id) ON DELETE CASCADE,
  last_check_at timestamptz NOT NULL DEFAULT now(),
  checked_url text,
  script_found boolean NOT NULL DEFAULT false,
  key_found boolean NOT NULL DEFAULT false,
  http_status integer,
  error_category text,
  detail text,
  observed_hostname text,
  tracker_version text
);

GRANT SELECT ON public.klout_site_diagnostics TO authenticated;
GRANT ALL ON public.klout_site_diagnostics TO service_role;

ALTER TABLE public.klout_site_diagnostics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read site diagnostics" ON public.klout_site_diagnostics
  FOR SELECT TO authenticated
  USING (public.klout_can_read_site(site_id));

-- funnel step matching operators
ALTER TABLE public.klout_funnel_steps
  ADD COLUMN IF NOT EXISTS operator text NOT NULL DEFAULT 'equals';
CREATE TABLE public.klout_portfolio_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.klout_workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX klout_portfolio_views_owner_idx ON public.klout_portfolio_views (user_id, workspace_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.klout_portfolio_views TO authenticated;
GRANT ALL ON public.klout_portfolio_views TO service_role;

ALTER TABLE public.klout_portfolio_views ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can read their own portfolio views"
  ON public.klout_portfolio_views FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.klout_is_workspace_member(workspace_id));

CREATE POLICY "Owners can create their own portfolio views"
  ON public.klout_portfolio_views FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.klout_is_workspace_writer(workspace_id));

CREATE POLICY "Owners can update their own portfolio views"
  ON public.klout_portfolio_views FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.klout_is_workspace_writer(workspace_id))
  WITH CHECK (user_id = auth.uid() AND public.klout_is_workspace_writer(workspace_id));

CREATE POLICY "Owners can delete their own portfolio views"
  ON public.klout_portfolio_views FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.klout_is_workspace_writer(workspace_id));

CREATE OR REPLACE FUNCTION public.klout_update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER klout_update_portfolio_views_updated_at
  BEFORE UPDATE ON public.klout_portfolio_views
  FOR EACH ROW EXECUTE FUNCTION public.klout_update_updated_at_column();
DROP POLICY "Owners can create their own portfolio views" ON public.klout_portfolio_views;
DROP POLICY "Owners can update their own portfolio views" ON public.klout_portfolio_views;
DROP POLICY "Owners can delete their own portfolio views" ON public.klout_portfolio_views;

CREATE POLICY "Owners can create their own portfolio views"
  ON public.klout_portfolio_views FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.klout_is_workspace_member(workspace_id));

CREATE POLICY "Owners can update their own portfolio views"
  ON public.klout_portfolio_views FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.klout_is_workspace_member(workspace_id))
  WITH CHECK (user_id = auth.uid() AND public.klout_is_workspace_member(workspace_id));

CREATE POLICY "Owners can delete their own portfolio views"
  ON public.klout_portfolio_views FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.klout_is_workspace_member(workspace_id));
CREATE TABLE public.klout_shared_dashboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.klout_workspaces(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.klout_sites(id) ON DELETE CASCADE,
  created_by uuid,
  title text,
  range_kind text NOT NULL DEFAULT 'relative' CHECK (range_kind IN ('relative','fixed')),
  range_id text NOT NULL DEFAULT '30d',
  from_at timestamptz,
  to_at timestamptz,
  metrics text[] NOT NULL DEFAULT ARRAY['visitors']::text[],
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz,
  revoked_at timestamptz,
  access_count integer NOT NULL DEFAULT 0,
  last_accessed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX klout_shared_dashboards_workspace_idx ON public.klout_shared_dashboards(workspace_id);
CREATE INDEX klout_shared_dashboards_site_idx ON public.klout_shared_dashboards(site_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.klout_shared_dashboards TO authenticated;
GRANT ALL ON public.klout_shared_dashboards TO service_role;

ALTER TABLE public.klout_shared_dashboards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members manage their workspace shared dashboards"
ON public.klout_shared_dashboards FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.klout_workspace_members m WHERE m.workspace_id = klout_shared_dashboards.workspace_id AND m.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.klout_workspace_members m WHERE m.workspace_id = klout_shared_dashboards.workspace_id AND m.user_id = auth.uid()));

CREATE TRIGGER klout_shared_dashboards_updated_at
BEFORE UPDATE ON public.klout_shared_dashboards
FOR EACH ROW EXECUTE FUNCTION public.klout_update_updated_at_column();
-- ============ first-login bootstrap ============
-- Atom's auth.users is shared with another app, so Klout must not hang a
-- trigger off it. The app calls this once a session exists instead.
create or replace function public.klout_ensure_workspace()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ws_id uuid;
  u record;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select m.workspace_id into ws_id
  from public.klout_workspace_members m
  where m.user_id = uid
  order by m.created_at
  limit 1;
  if ws_id is not null then
    return ws_id;
  end if;
  select email, raw_user_meta_data into u from auth.users where id = uid;
  insert into public.klout_profiles (id, email, display_name)
  values (uid, u.email, coalesce(u.raw_user_meta_data->>'display_name', split_part(coalesce(u.email, 'there'), '@', 1)))
  on conflict (id) do nothing;
  insert into public.klout_workspaces (name, owner_id) values ('My workspace', uid) returning id into ws_id;
  insert into public.klout_workspace_members (workspace_id, user_id, role) values (ws_id, uid, 'owner');
  return ws_id;
end;
$$;
revoke execute on function public.klout_ensure_workspace() from public, anon;
grant execute on function public.klout_ensure_workspace() to authenticated;
