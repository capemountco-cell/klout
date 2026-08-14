CREATE TABLE public.portfolio_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX portfolio_views_owner_idx ON public.portfolio_views (user_id, workspace_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.portfolio_views TO authenticated;
GRANT ALL ON public.portfolio_views TO service_role;

ALTER TABLE public.portfolio_views ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can read their own portfolio views"
  ON public.portfolio_views FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

CREATE POLICY "Owners can create their own portfolio views"
  ON public.portfolio_views FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_writer(workspace_id));

CREATE POLICY "Owners can update their own portfolio views"
  ON public.portfolio_views FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_writer(workspace_id))
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_writer(workspace_id));

CREATE POLICY "Owners can delete their own portfolio views"
  ON public.portfolio_views FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_writer(workspace_id));

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_portfolio_views_updated_at
  BEFORE UPDATE ON public.portfolio_views
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();