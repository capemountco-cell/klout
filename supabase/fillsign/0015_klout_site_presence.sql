-- How many people are on each site right now, counted like the Live page: anyone active in the last 5 minutes.
create or replace function public.klout_site_presence(_site_ids uuid[])
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('siteId', s.id, 'online', (
           select count(distinct e.visitor_id)::int from klout_events e
           where e.site_id = s.id and e.occurred_at >= now() - interval '5 minutes'
         ), 'lastEventAt', s.last_event_at)), '[]')
  from klout_sites s
  where s.id in (select i from unnest(_site_ids) i where klout_can_read_site(i));
$function$;

revoke all on function public.klout_site_presence(uuid[]) from public, anon;
grant execute on function public.klout_site_presence(uuid[]) to authenticated, service_role;
notify pgrst, 'reload schema';
