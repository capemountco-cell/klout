-- Google rank tracking: keywords, their daily checks, and the alerts the
-- iPhone app turns into notifications. Members choose what to track; only the
-- klout-rank Edge Function (service role) records positions.

create table public.klout_keywords (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  keyword text not null check (length(btrim(keyword)) between 1 and 120),
  domain text not null check (length(btrim(domain)) between 3 and 200),
  country text not null default 'us' check (country ~ '^[a-z]{2}$'),
  language text not null default 'en' check (language ~ '^[a-z]{2}$'),
  alert_threshold int not null default 3 check (alert_threshold between 1 and 30),
  last_position int,
  previous_position int,
  best_position int,
  last_url text,
  last_error text,
  last_checked_at timestamptz,
  attempted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index klout_keywords_unique on public.klout_keywords (site_id, lower(keyword), domain, country, language);
create index klout_keywords_due on public.klout_keywords (last_checked_at);

create table public.klout_rank_checks (
  id bigint generated always as identity primary key,
  keyword_id uuid not null references public.klout_keywords(id) on delete cascade,
  position int,               -- null: not found in the results searched
  depth int not null,
  url text,
  title text,
  checked_at timestamptz not null default now()
);
create index on public.klout_rank_checks (keyword_id, checked_at desc);

create table public.klout_rank_alerts (
  id bigint generated always as identity primary key,
  keyword_id uuid not null references public.klout_keywords(id) on delete cascade,
  kind text not null check (kind in ('up', 'down', 'entered', 'dropped', 'top10_in', 'top10_out')),
  from_position int,
  to_position int,
  created_at timestamptz not null default now()
);
create index on public.klout_rank_alerts (keyword_id, created_at desc);

-- Search credits spent per workspace per day, so nobody can run up the bill.
create table public.klout_rank_usage (
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  day date not null default current_date,
  credits int not null default 0,
  primary key (workspace_id, day)
);

alter table public.klout_keywords enable row level security;
alter table public.klout_rank_checks enable row level security;
alter table public.klout_rank_alerts enable row level security;
alter table public.klout_rank_usage enable row level security;

revoke all on public.klout_keywords, public.klout_rank_checks, public.klout_rank_alerts, public.klout_rank_usage from anon, authenticated;
grant all on public.klout_keywords, public.klout_rank_checks, public.klout_rank_alerts, public.klout_rank_usage to service_role;
grant select, delete on public.klout_keywords to authenticated;
grant insert (site_id, keyword, domain, country, language, alert_threshold) on public.klout_keywords to authenticated;
grant update (alert_threshold) on public.klout_keywords to authenticated;
grant select on public.klout_rank_checks, public.klout_rank_alerts to authenticated;

create policy "read keywords" on public.klout_keywords for select to authenticated using (public.klout_can_read_site(site_id));
create policy "write keywords" on public.klout_keywords for insert to authenticated with check (public.klout_can_write_site(site_id));
create policy "update keywords" on public.klout_keywords for update to authenticated using (public.klout_can_write_site(site_id)) with check (public.klout_can_write_site(site_id));
create policy "delete keywords" on public.klout_keywords for delete to authenticated using (public.klout_can_write_site(site_id));
create policy "read rank checks" on public.klout_rank_checks for select to authenticated
  using (exists (select 1 from public.klout_keywords k where k.id = keyword_id));
create policy "read rank alerts" on public.klout_rank_alerts for select to authenticated
  using (exists (select 1 from public.klout_keywords k where k.id = keyword_id));

create or replace function public.klout_keyword_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from klout_keywords k join klout_sites s on s.id = k.site_id
      where s.workspace_id = (select workspace_id from klout_sites where id = new.site_id)) >= 25 then
    raise exception 'You can track up to 25 keywords';
  end if;
  return new;
end;
$$;
revoke execute on function public.klout_keyword_limit() from public, anon, authenticated;
create trigger klout_keyword_limit before insert on public.klout_keywords
  for each row execute function public.klout_keyword_limit();

-- Hands out keywords to check. Daily run: anything not checked for 23 hours.
-- With _keyword_id: that one now, unless it was checked in the last 15 minutes.
-- Reserves the most credits a check can use, within a workspace and a global
-- daily limit, so calling this repeatedly cannot cost more than the schedule.
create or replace function public.klout_claim_keywords(_keyword_id uuid, _limit int, _credits int)
returns table (id uuid, keyword text, domain text, country text, language text)
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_total int;
  v_ok boolean;
begin
  perform pg_advisory_xact_lock(hashtext('klout_claim_keywords'));
  select coalesce(sum(u.credits), 0) into v_total from klout_rank_usage u where u.day = current_date;
  for r in
    select k.id, k.keyword, k.domain, k.country, k.language, s.workspace_id
    from klout_keywords k join klout_sites s on s.id = k.site_id
    where case when _keyword_id is null
      then coalesce(k.last_checked_at, '-infinity') < now() - interval '23 hours'
       and coalesce(k.attempted_at, '-infinity') < now() - interval '50 minutes'
      else k.id = _keyword_id
       and coalesce(k.last_checked_at, '-infinity') < now() - interval '15 minutes'
       and coalesce(k.attempted_at, '-infinity') < now() - interval '1 minute' end
    order by k.last_checked_at nulls first
    limit _limit
  loop
    exit when v_total + _credits > 1000;
    insert into klout_rank_usage as u (workspace_id, credits) values (r.workspace_id, _credits)
      on conflict (workspace_id, day) do update set credits = u.credits + _credits
        where u.credits + _credits <= 120
      returning true into v_ok;
    continue when v_ok is not true;
    v_total := v_total + _credits;
    v_ok := null;
    update klout_keywords k set attempted_at = now() where k.id = r.id;
    id := r.id; keyword := r.keyword; domain := r.domain; country := r.country; language := r.language;
    return next;
  end loop;
end;
$$;

-- Stores one result and raises an alert when the move is worth hearing about.
create or replace function public.klout_record_rank(
  _keyword_id uuid, _position int, _depth int, _url text, _title text, _error text, _refund int
) returns void language plpgsql security definer set search_path = public as $$
declare
  k klout_keywords%rowtype;
  v_kind text;
begin
  select * into k from klout_keywords where id = _keyword_id for update;
  if not found then return; end if;
  if _refund > 0 then
    update klout_rank_usage set credits = greatest(credits - _refund, 0)
    where day = current_date and workspace_id = (select workspace_id from klout_sites where id = k.site_id);
  end if;
  if _error is not null then
    update klout_keywords set last_error = left(_error, 200) where id = k.id;
    return;
  end if;

  insert into klout_rank_checks (keyword_id, position, depth, url, title)
  values (k.id, _position, _depth, left(_url, 1000), left(_title, 300));

  if k.last_checked_at is not null then
    v_kind := case
      when k.last_position is null and _position is null then null
      when k.last_position is null then 'entered'
      when _position is null then 'dropped'
      when k.last_position > 10 and _position <= 10 then 'top10_in'
      when k.last_position <= 10 and _position > 10 then 'top10_out'
      when k.last_position - _position >= k.alert_threshold then 'up'
      when _position - k.last_position >= k.alert_threshold then 'down'
    end;
    if v_kind is not null then
      insert into klout_rank_alerts (keyword_id, kind, from_position, to_position)
      values (k.id, v_kind, k.last_position, _position);
    end if;
  end if;

  update klout_keywords set
    previous_position = case when k.last_checked_at is null then null else k.last_position end,
    last_position = _position, last_url = left(_url, 1000), last_error = null, last_checked_at = now(),
    best_position = least(coalesce(k.best_position, _position), coalesce(_position, k.best_position))
  where id = k.id;
end;
$$;

revoke execute on function public.klout_claim_keywords(uuid, int, int) from public, anon, authenticated;
revoke execute on function public.klout_record_rank(uuid, int, int, text, text, text, int) from public, anon, authenticated;
grant execute on function public.klout_claim_keywords(uuid, int, int) to service_role;
grant execute on function public.klout_record_rank(uuid, int, int, text, text, text, int) to service_role;

-- Hourly; each keyword is still only checked once a day. The function needs no
-- secret from here: all a caller can do is start work that is already due.
select cron.schedule('klout-rank-check', '17 * * * *', $cron$
  select net.http_post(
    url := 'https://qxicmbqqyedtggaowvrr.supabase.co/functions/v1/klout-rank',
    headers := '{"content-type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.klout_keywords
                where coalesce(last_checked_at, '-infinity') < now() - interval '23 hours');
$cron$);

-- Lets klout-access say "that handle is taken" instead of a generic failure.
create or replace function public.klout_handle_taken(_handle text, _except uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from auth.users where lower(email) = lower(_handle) || '@device.local' and id <> _except);
$$;
revoke execute on function public.klout_handle_taken(text, uuid) from public, anon, authenticated;
grant execute on function public.klout_handle_taken(text, uuid) to service_role;
