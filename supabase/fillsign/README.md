# Klout on the fillsign Supabase project

Klout does not use Lovable Cloud. Its data lives in the `klout_*` tables and
`klout_*` functions of the **fillsign** Supabase project (`qxicmbqqyedtggaowvrr`),
next to other apps that share that project.

- `0001_klout_schema.sql` — every earlier migration, prefixed `klout_`. The
  original `on_auth_user_created` trigger is intentionally left out: fillsign's
  `auth.users` is shared, and that trigger would create a Klout workspace for
  every user of every app. Workspaces are created on first sign-in instead.
- `0002_klout_ingest.sql` — `klout_ingest()`, the one-transaction write path
  used by `/api/public/collect`, plus bot-detail columns on `klout_ingest_log`.

Both are already applied. They live outside `supabase/migrations` so Lovable
never tries to run them against a Cloud database.

## Server secret

The server needs one secret, named `KLOUT_SUPABASE_SECRET_KEY`: a fillsign
secret key (Supabase dashboard → Project Settings → API Keys → create a secret
key named `klout`). Add it to the project's secrets in Lovable. Without it,
account creation and event ingestion fail with a clear "Missing
KLOUT_SUPABASE_SECRET_KEY" error.

The URL and publishable key are in `src/lib/supabase/config.ts`; both are
public by design.
