-- Launch mode: check a keyword every 3 hours for 72 hours, then go back to daily.

alter table public.klout_keywords add column boost_until timestamptz;

-- A little under 3 hours, so a check is due when the schedule next comes round.
create or replace function public.klout_check_every(_boost_until timestamptz)
returns interval language sql stable set search_path = public as $$
  select case when _boost_until > now() then interval '2 hours 50 minutes' else interval '23 hours' end;
$$;
revoke execute on function public.klout_check_every(timestamptz) from public, anon, authenticated;
grant execute on function public.klout_check_every(timestamptz) to service_role;

-- Turns it on (72 hours from now) or off. One keyword can use 80 search credits
-- a day this way, so at most three at once fit in the workspace's 300 a day.
create or replace function public.klout_set_boost(_keyword_id uuid, _on boolean)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_workspace uuid;
  v_until timestamptz;
begin
  select s.workspace_id into v_workspace
  from klout_keywords k join klout_sites s on s.id = k.site_id
  where k.id = _keyword_id and klout_can_write_site(k.site_id);
  if not found then raise exception 'Keyword not found'; end if;
  perform pg_advisory_xact_lock(hashtext('klout_set_boost' || v_workspace::text));
  if _on then
    if (select count(*) from klout_keywords k join klout_sites s on s.id = k.site_id
        where s.workspace_id = v_workspace and k.boost_until > now() and k.id <> _keyword_id) >= 3 then
      raise exception 'You can check up to 3 keywords every 3 hours. Turn one off first.';
    end if;
    v_until := now() + interval '72 hours';
  end if;
  update klout_keywords set boost_until = v_until where id = _keyword_id;
  return v_until;
end;
$$;
revoke execute on function public.klout_set_boost(uuid, boolean) from public, anon;
grant execute on function public.klout_set_boost(uuid, boolean) to authenticated;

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
      then coalesce(k.last_checked_at, '-infinity') < now() - public.klout_check_every(k.boost_until)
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
        where u.credits + _credits <= 300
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

-- Every 15 minutes, so 3-hourly checks stay close to 3 hours apart. Nothing is
-- called unless a keyword is due.
select cron.schedule('klout-rank-check', '2,17,32,47 * * * *', $cron$
  select net.http_post(
    url := 'https://qxicmbqqyedtggaowvrr.supabase.co/functions/v1/klout-rank',
    headers := '{"content-type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.klout_keywords
                where coalesce(last_checked_at, '-infinity') < now() - public.klout_check_every(boost_until)
                  and coalesce(attempted_at, '-infinity') < now() - interval '50 minutes');
$cron$);
