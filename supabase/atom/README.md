# Klout on the Atom Supabase project

Klout does not use Lovable Cloud. Its data lives in the `klout_*` tables and
functions of the **Atom** Supabase project (`tbwbcxacblsasjcxqwqh`), next to
another app that shares that project.

- `0001_klout_schema.sql`: tables, row-level security and stats functions. There
  is no trigger on the shared `auth.users`; workspaces are created on first use.
- `0002_klout_ingest.sql`: `klout_ingest()`, the one-transaction write path.
- `0003_klout_no_secret.sql`: functions that let the app run on the public key
  alone. Each checks its own authority (site key, revenue secret hash, share
  token hash, or workspace membership).
- `functions/klout-restore/`: first sign-in for accounts copied from the old
  Lovable Cloud database. Temporary; see the comment in the file.

The SQL lives outside `supabase/migrations` so Lovable never runs it against a
Cloud database.

## Auth settings this relies on

- **Anonymous sign-ins on**: every browser gets a workspace with no account.
- **Email auto-confirm on**: saving a handle + PIN attaches a synthetic,
  undeliverable `@device.local` address to that anonymous user.

Klout needs **no secret key** in Lovable. `KLOUT_SUPABASE_SERVICE_ROLE_KEY` and
`KLOUT_SUPABASE_SECRET_KEY` are unused and can be deleted.
