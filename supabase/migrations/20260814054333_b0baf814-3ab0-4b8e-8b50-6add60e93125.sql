
-- ============ core identity ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  last_scope jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "own profile insert" on public.profiles for insert to authenticated with check (id = auth.uid());

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.workspaces to authenticated;
grant all on public.workspaces to service_role;

create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'owner',
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);
grant select, insert, update, delete on public.workspace_members to authenticated;
grant all on public.workspace_members to service_role;

create or replace function public.is_workspace_member(_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = _workspace_id and m.user_id = auth.uid()
  ) or exists (
    select 1 from public.workspaces w where w.id = _workspace_id and w.is_demo
  );
$$;

create or replace function public.is_workspace_writer(_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = _workspace_id and m.user_id = auth.uid()
  );
$$;

alter table public.workspaces enable row level security;
create policy "read workspaces" on public.workspaces for select to authenticated using (public.is_workspace_member(id));
create policy "update own workspaces" on public.workspaces for update to authenticated using (public.is_workspace_writer(id) and not is_demo) with check (not is_demo);
create policy "create workspaces" on public.workspaces for insert to authenticated with check (owner_id = auth.uid() and not is_demo);

alter table public.workspace_members enable row level security;
create policy "read members" on public.workspace_members for select to authenticated using (user_id = auth.uid() or public.is_workspace_writer(workspace_id));

-- ============ sites / tags ============
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  domain text,
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  allowed_hosts text[] not null default '{}',
  last_event_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.sites (workspace_id);
grant select, insert, update, delete on public.sites to authenticated;
grant all on public.sites to service_role;
alter table public.sites enable row level security;
create policy "read sites" on public.sites for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "write sites" on public.sites for insert to authenticated with check (public.is_workspace_writer(workspace_id));
create policy "update sites" on public.sites for update to authenticated using (public.is_workspace_writer(workspace_id)) with check (public.is_workspace_writer(workspace_id));
create policy "delete sites" on public.sites for delete to authenticated using (public.is_workspace_writer(workspace_id));

create or replace function public.can_read_site(_site_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sites s where s.id = _site_id and public.is_workspace_member(s.workspace_id));
$$;
create or replace function public.can_write_site(_site_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sites s where s.id = _site_id and public.is_workspace_writer(s.workspace_id));
$$;

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  color text not null default 'neutral',
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
grant select, insert, update, delete on public.tags to authenticated;
grant all on public.tags to service_role;
alter table public.tags enable row level security;
create policy "read tags" on public.tags for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "write tags" on public.tags for insert to authenticated with check (public.is_workspace_writer(workspace_id));
create policy "update tags" on public.tags for update to authenticated using (public.is_workspace_writer(workspace_id)) with check (public.is_workspace_writer(workspace_id));
create policy "delete tags" on public.tags for delete to authenticated using (public.is_workspace_writer(workspace_id));

create table public.site_tags (
  site_id uuid not null references public.sites(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  primary key (site_id, tag_id)
);
grant select, insert, delete on public.site_tags to authenticated;
grant all on public.site_tags to service_role;
alter table public.site_tags enable row level security;
create policy "read site_tags" on public.site_tags for select to authenticated using (public.can_read_site(site_id));
create policy "write site_tags" on public.site_tags for insert to authenticated with check (public.can_write_site(site_id));
create policy "delete site_tags" on public.site_tags for delete to authenticated using (public.can_write_site(site_id));

create table public.tracking_keys (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  public_key text not null unique,
  secret_hash text,
  secret_hint text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
grant select on public.tracking_keys to authenticated;
grant all on public.tracking_keys to service_role;
alter table public.tracking_keys enable row level security;
create policy "read tracking keys" on public.tracking_keys for select to authenticated using (public.can_read_site(site_id));

-- ============ analytics data ============
create table public.visitors (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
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
create index on public.visitors (site_id, last_seen_at);
grant select on public.visitors to authenticated;
grant all on public.visitors to service_role;
alter table public.visitors enable row level security;
create policy "read visitors" on public.visitors for select to authenticated using (public.can_read_site(site_id));

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  visitor_id uuid not null references public.visitors(id) on delete cascade,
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
create index on public.sessions (site_id, started_at);
grant select on public.sessions to authenticated;
grant all on public.sessions to service_role;
alter table public.sessions enable row level security;
create policy "read sessions" on public.sessions for select to authenticated using (public.can_read_site(site_id));

create table public.events (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  visitor_id uuid references public.visitors(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete cascade,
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
create index on public.events (site_id, occurred_at);
create index on public.events (session_id);
grant select on public.events to authenticated;
grant all on public.events to service_role;
alter table public.events enable row level security;
create policy "read events" on public.events for select to authenticated using (public.can_read_site(site_id));

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  external_id text not null,
  visitor_id uuid references public.visitors(id) on delete set null,
  ltv_minor bigint not null default 0,
  currency text not null default 'USD',
  first_seen_at timestamptz not null default now(),
  unique (site_id, external_id)
);
grant select on public.customers to authenticated;
grant all on public.customers to service_role;
alter table public.customers enable row level security;
create policy "read customers" on public.customers for select to authenticated using (public.can_read_site(site_id));

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  visitor_id uuid references public.visitors(id) on delete set null,
  session_id uuid references public.sessions(id) on delete set null,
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
create index on public.purchases (site_id, occurred_at);
grant select on public.purchases to authenticated;
grant all on public.purchases to service_role;
alter table public.purchases enable row level security;
create policy "read purchases" on public.purchases for select to authenticated using (public.can_read_site(site_id));

-- ============ goals / funnels ============
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  name text not null,
  kind text not null default 'path',
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.goals to authenticated;
grant all on public.goals to service_role;
alter table public.goals enable row level security;
create policy "read goals" on public.goals for select to authenticated using (public.can_read_site(site_id));
create policy "write goals" on public.goals for insert to authenticated with check (public.can_write_site(site_id));
create policy "update goals" on public.goals for update to authenticated using (public.can_write_site(site_id)) with check (public.can_write_site(site_id));
create policy "delete goals" on public.goals for delete to authenticated using (public.can_write_site(site_id));

create table public.goal_rules (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  match_type text not null default 'path',
  operator text not null default 'equals',
  value text not null
);
grant select, insert, update, delete on public.goal_rules to authenticated;
grant all on public.goal_rules to service_role;
alter table public.goal_rules enable row level security;
create or replace function public.can_read_goal(_goal_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.goals g where g.id = _goal_id and public.can_read_site(g.site_id));
$$;
create or replace function public.can_write_goal(_goal_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.goals g where g.id = _goal_id and public.can_write_site(g.site_id));
$$;
create policy "read goal rules" on public.goal_rules for select to authenticated using (public.can_read_goal(goal_id));
create policy "write goal rules" on public.goal_rules for insert to authenticated with check (public.can_write_goal(goal_id));
create policy "update goal rules" on public.goal_rules for update to authenticated using (public.can_write_goal(goal_id)) with check (public.can_write_goal(goal_id));
create policy "delete goal rules" on public.goal_rules for delete to authenticated using (public.can_write_goal(goal_id));

create table public.funnels (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.funnels to authenticated;
grant all on public.funnels to service_role;
alter table public.funnels enable row level security;
create policy "read funnels" on public.funnels for select to authenticated using (public.can_read_site(site_id));
create policy "write funnels" on public.funnels for insert to authenticated with check (public.can_write_site(site_id));
create policy "update funnels" on public.funnels for update to authenticated using (public.can_write_site(site_id)) with check (public.can_write_site(site_id));
create policy "delete funnels" on public.funnels for delete to authenticated using (public.can_write_site(site_id));

create table public.funnel_steps (
  id uuid primary key default gen_random_uuid(),
  funnel_id uuid not null references public.funnels(id) on delete cascade,
  position integer not null,
  kind text not null default 'path',
  value text not null,
  label text,
  unique (funnel_id, position)
);
grant select, insert, update, delete on public.funnel_steps to authenticated;
grant all on public.funnel_steps to service_role;
alter table public.funnel_steps enable row level security;
create or replace function public.can_read_funnel(_funnel_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.funnels f where f.id = _funnel_id and public.can_read_site(f.site_id));
$$;
create or replace function public.can_write_funnel(_funnel_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.funnels f where f.id = _funnel_id and public.can_write_site(f.site_id));
$$;
create policy "read funnel steps" on public.funnel_steps for select to authenticated using (public.can_read_funnel(funnel_id));
create policy "write funnel steps" on public.funnel_steps for insert to authenticated with check (public.can_write_funnel(funnel_id));
create policy "update funnel steps" on public.funnel_steps for update to authenticated using (public.can_write_funnel(funnel_id)) with check (public.can_write_funnel(funnel_id));
create policy "delete funnel steps" on public.funnel_steps for delete to authenticated using (public.can_write_funnel(funnel_id));

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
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
grant select on public.insights to authenticated;
grant all on public.insights to service_role;
alter table public.insights enable row level security;
create policy "read insights" on public.insights for select to authenticated using (public.can_read_site(site_id));

create table public.usage_counters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period_month date not null,
  event_count bigint not null default 0,
  purchase_count bigint not null default 0,
  updated_at timestamptz not null default now(),
  unique (workspace_id, period_month)
);
grant select on public.usage_counters to authenticated;
grant all on public.usage_counters to service_role;
alter table public.usage_counters enable row level security;
create policy "read usage" on public.usage_counters for select to authenticated using (public.is_workspace_member(workspace_id));

-- ============ signup bootstrap ============
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare ws_id uuid;
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email,'there'), '@', 1)));

  insert into public.workspaces (name, owner_id) values ('My workspace', new.id) returning id into ws_id;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws_id, new.id, 'owner');
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
