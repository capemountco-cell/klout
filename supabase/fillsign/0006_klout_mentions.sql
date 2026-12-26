-- Posts on X that mention a phrase, shown on top of the traffic chart. Members
-- choose the phrases; only the klout-mentions Edge Function records posts.

create table public.klout_mention_terms (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  term text not null check (length(btrim(term)) between 2 and 80 and term !~ '["\r\n]'),
  last_error text,
  last_checked_at timestamptz,
  attempted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index klout_mention_terms_unique on public.klout_mention_terms (site_id, lower(term));

create table public.klout_mentions (
  term_id uuid not null references public.klout_mention_terms(id) on delete cascade,
  tweet_id bigint not null,
  site_id uuid not null references public.klout_sites(id) on delete cascade,
  posted_at timestamptz not null,
  author_name text not null,
  author_handle text not null,
  author_avatar text,
  body text not null,
  likes int not null default 0,
  replies int not null default 0,
  reposts int not null default 0,
  views int not null default 0,
  primary key (term_id, tweet_id)
);
create index on public.klout_mentions (site_id, posted_at desc);

-- Search calls spent per workspace per day, so nobody can run up the bill.
create table public.klout_mention_usage (
  workspace_id uuid not null references public.klout_workspaces(id) on delete cascade,
  day date not null default current_date,
  calls int not null default 0,
  primary key (workspace_id, day)
);

alter table public.klout_mention_terms enable row level security;
alter table public.klout_mentions enable row level security;
alter table public.klout_mention_usage enable row level security;
revoke all on public.klout_mention_terms, public.klout_mentions, public.klout_mention_usage from anon, authenticated;
grant all on public.klout_mention_terms, public.klout_mentions, public.klout_mention_usage to service_role;
grant select, delete on public.klout_mention_terms to authenticated;
grant insert (site_id, term) on public.klout_mention_terms to authenticated;
create policy "read mention terms" on public.klout_mention_terms for select to authenticated using (public.klout_can_read_site(site_id));
create policy "add mention terms" on public.klout_mention_terms for insert to authenticated with check (public.klout_can_write_site(site_id));
create policy "delete mention terms" on public.klout_mention_terms for delete to authenticated using (public.klout_can_write_site(site_id));

create or replace function public.klout_mention_term_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_workspace uuid;
begin
  select workspace_id into v_workspace from klout_sites where id = new.site_id;
  perform pg_advisory_xact_lock(hashtext('klout_mention_terms' || v_workspace::text));
  if (select count(*) from klout_mention_terms t join klout_sites s on s.id = t.site_id where s.workspace_id = v_workspace) >= 10 then
    raise exception 'You can follow up to 10 phrases on X';
  end if;
  return new;
end;
$$;
revoke execute on function public.klout_mention_term_limit() from public, anon, authenticated;
create trigger klout_mention_term_limit before insert on public.klout_mention_terms
  for each row execute function public.klout_mention_term_limit();

-- Hands out phrases to search: hourly, or one now if it wasn't just searched.
-- The first search looks further back, so it may use more calls. Reserves the
-- most a search can use, within a workspace and a global daily limit.
create or replace function public.klout_claim_mentions(_term_id uuid, _limit int)
returns table (id uuid, term text, newest text, since date, pages int)
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_total int;
  v_pages int;
  v_ok boolean;
begin
  perform pg_advisory_xact_lock(hashtext('klout_claim_mentions'));
  select coalesce(sum(u.calls), 0) into v_total from klout_mention_usage u where u.day = current_date;
  for r in
    select t.id, t.term, t.last_checked_at, s.workspace_id
    from klout_mention_terms t join klout_sites s on s.id = t.site_id
    where case when _term_id is null
      then coalesce(t.last_checked_at, '-infinity') < now() - interval '55 minutes'
       and coalesce(t.attempted_at, '-infinity') < now() - interval '25 minutes'
      else t.id = _term_id
       and coalesce(t.last_checked_at, '-infinity') < now() - interval '10 minutes'
       and coalesce(t.attempted_at, '-infinity') < now() - interval '1 minute' end
    order by t.last_checked_at nulls first
    limit _limit
  loop
    v_pages := case when r.last_checked_at is null then 10 else 3 end;
    exit when v_total + v_pages > 1000;
    v_ok := null;
    insert into klout_mention_usage as u (workspace_id, calls) values (r.workspace_id, v_pages)
      on conflict (workspace_id, day) do update set calls = u.calls + v_pages where u.calls + v_pages <= 300
      returning true into v_ok;
    continue when v_ok is not true;
    v_total := v_total + v_pages;
    update klout_mention_terms t set attempted_at = now() where t.id = r.id;
    id := r.id; term := r.term; pages := v_pages;
    newest := (select max(m.tweet_id)::text from klout_mentions m where m.term_id = r.id);
    since := case when r.last_checked_at is null then current_date - 30 else (r.last_checked_at - interval '1 day')::date end;
    return next;
  end loop;
end;
$$;

-- Saves what a search found, with fresh like and view counts for known posts.
create or replace function public.klout_record_mentions(_term_id uuid, _posts jsonb, _error text, _refund int)
returns int language plpgsql security definer set search_path = public as $$
declare
  t klout_mention_terms%rowtype;
  v_saved int;
begin
  select * into t from klout_mention_terms where id = _term_id for update;
  if not found then return 0; end if;
  if _refund > 0 then
    update klout_mention_usage set calls = greatest(calls - _refund, 0)
    where day = current_date and workspace_id = (select workspace_id from klout_sites where id = t.site_id);
  end if;
  insert into klout_mentions (term_id, tweet_id, site_id, posted_at, author_name, author_handle, author_avatar, body, likes, replies, reposts, views)
  select distinct on (p.id) t.id, p.id::bigint, t.site_id, p.posted_at, p.name, p.handle, p.avatar, p.body, p.likes, p.replies, p.reposts, p.views
  from jsonb_to_recordset(coalesce(_posts, '[]')) as p(id text, posted_at timestamptz, name text, handle text, avatar text, body text, likes int, replies int, reposts int, views int)
  on conflict (term_id, tweet_id) do update set
    likes = excluded.likes, replies = excluded.replies, reposts = excluded.reposts, views = excluded.views, author_avatar = excluded.author_avatar;
  get diagnostics v_saved = row_count;
  update klout_mention_terms set last_error = left(_error, 200),
    last_checked_at = case when _error is null then now() else last_checked_at end
  where id = t.id;
  return v_saved;
end;
$$;

revoke execute on function public.klout_claim_mentions(uuid, int) from public, anon, authenticated;
revoke execute on function public.klout_record_mentions(uuid, jsonb, text, int) from public, anon, authenticated;
grant execute on function public.klout_claim_mentions(uuid, int) to service_role;
grant execute on function public.klout_record_mentions(uuid, jsonb, text, int) to service_role;

-- Posts per UTC day, matching the chart, with the most seen authors' pictures.
create or replace function public.klout_mentions_daily(_site_ids uuid[], _from timestamptz, _to timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with posts as (
    select distinct on (m.tweet_id) m.tweet_id, m.author_handle, m.author_avatar, m.views, (m.posted_at at time zone 'utc')::date as day
    from klout_mentions m
    where m.site_id in (select s from unnest(_site_ids) s where klout_can_read_site(s))
      and m.posted_at >= _from and m.posted_at <= _to
  ), ranked as (
    select *, row_number() over (partition by day order by (author_avatar is null), views desc, tweet_id) as n from posts
  )
  select coalesce(jsonb_agg(d order by d.day), '[]') from (
    select day, count(*)::int as count,
           coalesce(jsonb_agg(author_avatar order by n) filter (where n <= 2 and author_avatar is not null), '[]') as avatars
    from ranked group by day
  ) d;
$$;

-- The posts themselves, most seen first. _day is a UTC day.
create or replace function public.klout_mentions_list(_site_ids uuid[], _day date, _limit int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(p order by p.views desc, p.id desc), '[]') from (
    select * from (
      select distinct on (m.tweet_id) m.tweet_id::text as id, m.posted_at, m.author_name as name, m.author_handle as handle,
             m.author_avatar as avatar, m.body, m.likes, m.replies, m.reposts, m.views
      from klout_mentions m
      where m.site_id in (select s from unnest(_site_ids) s where klout_can_read_site(s))
        and m.posted_at >= (_day::timestamp at time zone 'utc') and m.posted_at < ((_day + 1)::timestamp at time zone 'utc')
    ) u order by u.views desc, u.id desc limit least(greatest(_limit, 1), 100)
  ) p;
$$;
revoke execute on function public.klout_mentions_daily(uuid[], timestamptz, timestamptz) from public, anon;
revoke execute on function public.klout_mentions_list(uuid[], date, int) from public, anon;
grant execute on function public.klout_mentions_daily(uuid[], timestamptz, timestamptz) to authenticated;
grant execute on function public.klout_mentions_list(uuid[], date, int) to authenticated;

-- Every 15 minutes, and only when a phrase is due.
select cron.schedule('klout-mentions-check', '9,24,39,54 * * * *', $cron$
  select net.http_post(
    url := 'https://qxicmbqqyedtggaowvrr.supabase.co/functions/v1/klout-mentions',
    headers := '{"content-type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.klout_mention_terms
                where coalesce(last_checked_at, '-infinity') < now() - interval '55 minutes'
                  and coalesce(attempted_at, '-infinity') < now() - interval '25 minutes');
$cron$);
