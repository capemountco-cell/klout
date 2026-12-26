-- Tells a keyword's first check apart from one that was outside the top 100
-- last time: both have no previous_position.
alter table public.klout_keywords add column if not exists compared boolean not null default false;
update public.klout_keywords k set compared = true
where not compared and (select count(*) from public.klout_rank_checks c where c.keyword_id = k.id) > 1;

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
    compared = k.last_checked_at is not null,
    previous_position = case when k.last_checked_at is null then null else k.last_position end,
    last_position = _position, last_url = left(_url, 1000), last_error = null, last_checked_at = now(),
    best_position = least(coalesce(k.best_position, _position), coalesce(_position, k.best_position))
  where id = k.id;
end;
$$;
