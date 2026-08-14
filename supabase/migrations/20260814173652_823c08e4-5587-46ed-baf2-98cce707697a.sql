CREATE TABLE public.shared_dashboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  created_by uuid,
  title text,
  range_kind text NOT NULL DEFAULT 'relative' CHECK (range_kind IN ('relative','fixed')),
  range_id text NOT NULL DEFAULT '30d',
  from_at timestamptz,
  to_at timestamptz,
  metrics text[] NOT NULL DEFAULT ARRAY['visitors']::text[],
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz,
  revoked_at timestamptz,
  access_count integer NOT NULL DEFAULT 0,
  last_accessed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX shared_dashboards_workspace_idx ON public.shared_dashboards(workspace_id);
CREATE INDEX shared_dashboards_site_idx ON public.shared_dashboards(site_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_dashboards TO authenticated;
GRANT ALL ON public.shared_dashboards TO service_role;

ALTER TABLE public.shared_dashboards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members manage their workspace shared dashboards"
ON public.shared_dashboards FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = shared_dashboards.workspace_id AND m.user_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = shared_dashboards.workspace_id AND m.user_id = auth.uid()));

CREATE TRIGGER shared_dashboards_updated_at
BEFORE UPDATE ON public.shared_dashboards
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();