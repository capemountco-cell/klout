revoke execute on function public.stats_totals(uuid[], timestamptz, timestamptz, boolean) from public, anon;
revoke execute on function public.stats_timeseries(uuid[], timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.stats_breakdown(uuid[], timestamptz, timestamptz, text, int) from public, anon;
revoke execute on function public.stats_live(uuid[]) from public, anon;
revoke execute on function public.event_matches_goal(uuid, text, text) from public, anon;
revoke execute on function public.assert_can_read_sites(uuid[]) from public, anon;
revoke execute on function public.traffic_channel(text, text) from public, anon;

grant execute on function public.stats_totals(uuid[], timestamptz, timestamptz, boolean) to authenticated, service_role;
grant execute on function public.stats_timeseries(uuid[], timestamptz, timestamptz, text) to authenticated, service_role;
grant execute on function public.stats_breakdown(uuid[], timestamptz, timestamptz, text, int) to authenticated, service_role;
grant execute on function public.stats_live(uuid[]) to authenticated, service_role;
grant execute on function public.event_matches_goal(uuid, text, text) to authenticated, service_role;
grant execute on function public.traffic_channel(text, text) to authenticated, service_role;