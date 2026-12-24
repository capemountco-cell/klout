-- Google answers the same search differently from one moment to the next, so a
-- check asks for page one several times. These keep how many answers had the site.
alter table public.klout_rank_checks add column if not exists seen_in int, add column if not exists searches int;
alter table public.klout_keywords add column if not exists last_seen_in int, add column if not exists last_searches int;

drop function if exists public.klout_record_rank(uuid, int, int, text, text, text, int);
create or replace function public.klout_record_rank(
  _keyword_id uuid, _position int, _depth int, _url text, _title text, _error text, _refund int,
  _seen_in int default null, _searches int default null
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

  insert into klout_rank_checks (keyword_id, position, depth, url, title, seen_in, searches)
  values (k.id, _position, _depth, left(_url, 1000), left(_title, 300), _seen_in, _searches);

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
    compared = k.last_checked_at is not null,
    previous_position = case when k.last_checked_at is null then null else k.last_position end,
    last_seen_in = _seen_in, last_searches = _searches,
    last_position = _position, last_url = left(_url, 1000), last_error = null, last_checked_at = now(),
    best_position = least(coalesce(k.best_position, _position), coalesce(_position, k.best_position))
  where id = k.id;
end;
$$;
revoke execute on function public.klout_record_rank(uuid, int, int, text, text, text, int, int, int) from public, anon, authenticated;
grant execute on function public.klout_record_rank(uuid, int, int, text, text, text, int, int, int) to service_role;

-- A check now uses about 15 searches instead of 10 when a site isn't found (30
-- at most), so a workspace may use 600 a day. The total stays at 1000.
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
