-- Some positions come and go. Keep the last one a keyword had, and when, so the
-- app can still show it after the site has dropped out.
alter table public.klout_keywords add column if not exists ranked_position int, add column if not exists ranked_at timestamptz;

create or replace function public.klout_note_ranked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update klout_keywords set ranked_position = new.position, ranked_at = new.checked_at where id = new.keyword_id;
  return null;
end;
$$;
revoke execute on function public.klout_note_ranked() from public, anon, authenticated;

drop trigger if exists klout_note_ranked on public.klout_rank_checks;
create trigger klout_note_ranked after insert on public.klout_rank_checks
  for each row when (new.position is not null) execute function public.klout_note_ranked();

update public.klout_keywords k set ranked_position = c.position, ranked_at = c.checked_at
from (select distinct on (keyword_id) keyword_id, position, checked_at from public.klout_rank_checks
      where position is not null order by keyword_id, checked_at desc) c
where c.keyword_id = k.id;
