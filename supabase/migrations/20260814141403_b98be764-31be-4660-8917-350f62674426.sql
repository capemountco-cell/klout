DROP POLICY "Owners can create their own portfolio views" ON public.portfolio_views;
DROP POLICY "Owners can update their own portfolio views" ON public.portfolio_views;
DROP POLICY "Owners can delete their own portfolio views" ON public.portfolio_views;

CREATE POLICY "Owners can create their own portfolio views"
  ON public.portfolio_views FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

CREATE POLICY "Owners can update their own portfolio views"
  ON public.portfolio_views FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_member(workspace_id))
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

CREATE POLICY "Owners can delete their own portfolio views"
  ON public.portfolio_views FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_member(workspace_id));