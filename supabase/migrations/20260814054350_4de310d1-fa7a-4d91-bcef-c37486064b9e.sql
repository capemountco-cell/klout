
revoke execute on function public.is_workspace_member(uuid) from public, anon;
revoke execute on function public.is_workspace_writer(uuid) from public, anon;
revoke execute on function public.can_read_site(uuid) from public, anon;
revoke execute on function public.can_write_site(uuid) from public, anon;
revoke execute on function public.can_read_goal(uuid) from public, anon;
revoke execute on function public.can_write_goal(uuid) from public, anon;
revoke execute on function public.can_read_funnel(uuid) from public, anon;
revoke execute on function public.can_write_funnel(uuid) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
