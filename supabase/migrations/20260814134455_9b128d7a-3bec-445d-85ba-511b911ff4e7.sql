-- ingest log (diagnostics only, never used for analytics)
CREATE TABLE public.ingest_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  accepted boolean NOT NULL,
  is_diagnostic boolean NOT NULL DEFAULT false,
  event_type text,
  path text,
  status integer NOT NULL,
  error_category text,
  detail text,
  hostname text,
  tracker_version text
);

CREATE INDEX ingest_log_site_time_idx ON public.ingest_log (site_id, occurred_at DESC);

GRANT SELECT ON public.ingest_log TO authenticated;
GRANT ALL ON public.ingest_log TO service_role;

ALTER TABLE public.ingest_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read ingest log" ON public.ingest_log
  FOR SELECT TO authenticated
  USING (can_read_site(site_id));

-- latest installation check per site
CREATE TABLE public.site_diagnostics (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  last_check_at timestamptz NOT NULL DEFAULT now(),
  checked_url text,
  script_found boolean NOT NULL DEFAULT false,
  key_found boolean NOT NULL DEFAULT false,
  http_status integer,
  error_category text,
  detail text,
  observed_hostname text,
  tracker_version text
);

GRANT SELECT ON public.site_diagnostics TO authenticated;
GRANT ALL ON public.site_diagnostics TO service_role;

ALTER TABLE public.site_diagnostics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read site diagnostics" ON public.site_diagnostics
  FOR SELECT TO authenticated
  USING (can_read_site(site_id));

-- funnel step matching operators
ALTER TABLE public.funnel_steps
  ADD COLUMN IF NOT EXISTS operator text NOT NULL DEFAULT 'equals';