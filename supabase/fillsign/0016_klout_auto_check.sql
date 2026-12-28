-- Automatic checks can be turned off, and a keyword can be tracked for any
-- address without adding it as a website first.

alter table public.klout_workspaces add column if not exists auto_check boolean not null default true;
-- Holds keywords for an address that isn't one of the owner's websites. Never listed.
alter table public.klout_sites add column if not exists rank_only boolean not null default false;
create unique index if not exists klout_sites_rank_only on public.klout_sites (workspace_id, domain) where rank_only;

-- Keywords the schedule should check now. Every 3 hours was asked for by itself,
-- so it carries on when the daily check is off.
create or replace function public.klout_due_keywords()
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select k.id
  from klout_keywords k join klout_sites s on s.id = k.site_id join klout_workspaces w on w.id = s.workspace_id
  where (w.auto_check or k.boost_until > now())
    and coalesce(k.last_checked_at, '-infinity') < now() - klout_check_every(k.boost_until)
    and coalesce(k.attempted_at, '-infinity') < now() - interval '50 minutes'
$$;

create or replace function public.klout_claim_keywords(_keyword_id uuid, _limit integer, _credits integer)
returns table(id uuid, keyword text, domain text, country text, language text)
language plpgsql security definer set search_path to 'public' as $$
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
      then k.id in (select klout_due_keywords())
      else k.id = _keyword_id
       and coalesce(k.last_checked_at, '-infinity') < now() - interval '15 minutes'
       and coalesce(k.attempted_at, '-infinity') < now() - interval '1 minute' end
    order by k.last_checked_at nulls first
    limit _limit
  loop
    exit when v_total + _credits > 1000;
    insert into klout_rank_usage as u (workspace_id, credits) values (r.workspace_id, _credits)
      on conflict (workspace_id, day) do update set credits = u.credits + _credits
        where u.credits + _credits <= 600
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

-- Whether a check was turned down because the day's searches are used up.
create or replace function public.klout_rank_limited(_keyword_id uuid, _credits integer)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(u.credits), 0) + _credits > 1000
      or coalesce(sum(u.credits) filter (where u.workspace_id =
           (select s.workspace_id from klout_keywords k join klout_sites s on s.id = k.site_id where k.id = _keyword_id)), 0) + _credits > 600
  from klout_rank_usage u where u.day = current_date
$$;

-- Where keywords for an address belong: its website when there is one.
create or replace function public.klout_track_domain(_domain text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_workspace uuid := klout_ensure_workspace();
  v_domain text := regexp_replace(lower(btrim(_domain)), '^www\.', '');
  v_site uuid;
begin
  if v_domain !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' or length(v_domain) > 200 then raise exception 'That isn''t a website address'; end if;
  select id into v_site from klout_sites
    where workspace_id = v_workspace and regexp_replace(lower(domain), '^www\.', '') = v_domain
    order by rank_only, created_at limit 1;
  if v_site is not null then return v_site; end if;
  if (select count(*) from klout_sites where workspace_id = v_workspace and rank_only) >= 25 then raise exception 'You can track up to 25 keywords'; end if;
  insert into klout_sites (workspace_id, name, domain, rank_only) values (v_workspace, v_domain, v_domain, true)
    on conflict (workspace_id, domain) where rank_only do update set name = excluded.name
    returning id into v_site;
  return v_site;
end;
$$;

-- Adding the website later takes its keywords and their history along. Runs once
-- the site has its key, because the app removes a site that didn't get one.
create or replace function public.klout_adopt_keywords()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update klout_keywords k set site_id = new.site_id
  from klout_sites mine, klout_sites held
  where mine.id = new.site_id and not mine.rank_only and held.rank_only
    and held.workspace_id = mine.workspace_id and held.domain = regexp_replace(lower(mine.domain), '^www\.', '')
    and k.site_id = held.id
    and not exists (select 1 from klout_keywords o where o.site_id = mine.id and lower(o.keyword) = lower(k.keyword)
                    and o.domain = k.domain and o.country = k.country and o.language = k.language);
  return null;
end;
$$;
drop trigger if exists klout_adopt_keywords on public.klout_tracking_keys;
create trigger klout_adopt_keywords after insert on public.klout_tracking_keys for each row execute function public.klout_adopt_keywords();

-- An address goes with its last keyword.
create or replace function public.klout_drop_rank_only()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  delete from klout_sites s where s.id = old.site_id and s.rank_only and not exists (select 1 from klout_keywords k where k.site_id = s.id);
  return null;
end;
$$;
drop trigger if exists klout_drop_rank_only on public.klout_keywords;
create trigger klout_drop_rank_only after delete or update of site_id on public.klout_keywords for each row execute function public.klout_drop_rank_only();

revoke execute on function public.klout_due_keywords(), public.klout_rank_limited(uuid, integer), public.klout_claim_keywords(uuid, integer, integer),
  public.klout_adopt_keywords(), public.klout_drop_rank_only(), public.klout_track_domain(text) from public, anon, authenticated;
grant execute on function public.klout_due_keywords(), public.klout_rank_limited(uuid, integer), public.klout_claim_keywords(uuid, integer, integer) to service_role;
grant execute on function public.klout_track_domain(text) to authenticated, service_role;

-- Every change is worth hearing about unless the owner says otherwise.
alter table public.klout_keywords alter column alert_threshold set default 1;

select cron.alter_job((select jobid from cron.job where jobname = 'klout-rank-check'), command := $cmd$
  select net.http_post(
    url := 'https://qxicmbqqyedtggaowvrr.supabase.co/functions/v1/klout-rank',
    headers := '{"content-type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.klout_due_keywords());
$cmd$);
