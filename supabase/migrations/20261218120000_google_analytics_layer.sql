-- Google Analytics layer.
--
-- A site can now be backed by a GA4 property instead of the first-party
-- tracker. Its analytics are read live from the Google Analytics Data API;
-- nothing about the property's traffic is stored here.
--
-- Idempotent on purpose: it is safe to run more than once.

alter table public.sites
  add column if not exists ga_property_id text,
  add column if not exists ga_property_name text;

create index if not exists sites_ga_property_idx on public.sites (ga_property_id)
  where ga_property_id is not null;

-- One Google account per workspace. The refresh token is a long-lived
-- credential, so the table has row level security on and NO policies for
-- anon or authenticated: only server code using the service role can read or
-- write it, after proving workspace membership with the caller's own client.
create table if not exists public.google_connections (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  connected_by uuid,
  google_email text,
  refresh_token text not null,
  access_token text,
  access_token_expires_at timestamptz,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_connections enable row level security;

revoke all on public.google_connections from anon, authenticated;
grant all on public.google_connections to service_role;

drop trigger if exists google_connections_updated_at on public.google_connections;
create trigger google_connections_updated_at
before update on public.google_connections
for each row execute function public.update_updated_at_column();
