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

- `0003_klout_no_secret.sql` — the functions that let the app run on the
  public key alone. Each one checks its own authority before it touches data:
  `klout_collect` / `klout_log_for_key` (tracking key + allowed hosts),
  `klout_record_purchase` (revenue secret, compared by SHA-256 hash),
  `klout_share_data` (share-token hash, revocation, expiry; returns only the
  columns the shared view needs), and `klout_create_tracking_key`,
  `klout_rotate_revenue_secret`, `klout_save_diagnostic`, `klout_log_for_site`
  (signed-in members of the site's workspace only).
- `functions/klout-account/` — the `klout-account` Edge Function, which creates
  handle + PIN accounts already confirmed. Supabase gives the function its own
  service-role key, so that key never leaves Supabase.

- `0006_klout_mentions.sql` and `functions/klout-mentions/`: posts on X. Searches
  each phrase hourly through GetXAPI, using the first of the secrets
  `KLOUT_GETXAPI_KEY`, `GETXAPI_KEY`, `TWITTER_GETXAPI_KEY` that has credit. Capped
  at 300 calls a day per workspace and 1,000 in all ($0.001 each).
- `0007_klout_live_feed.sql`: keeps page-speed readings out of the Live feed.
- `0008_klout_open_pages.sql`: tells the app which site a page or error belongs to.

- `0009_klout_site_visitors.sql`: visitors per site, for the cards on the overview.

- `0010_klout_insights.sql`: daily history and the causes behind the insights.

- `0011_klout_rank_compared.sql`: tells a first rank check from a keyword that just entered the top 100.

- `0012_klout_rank_samples.sql`: each rank check asks Google several times, because its answers vary.

- `0013_klout_last_ranked.sql`: the last position each keyword had, and when.

- `0014_klout_local_days.sql`: days follow the viewer's time zone, and one day can be read by the hour.

- `0015_klout_site_presence.sql`: how many people are on each site right now.

- `0016_klout_auto_check.sql`: a switch for the daily checks, and keywords for any address without adding it as a website.

All of it is already applied and deployed. The SQL lives outside
`supabase/migrations` so Lovable never tries to run it against a Cloud database.

## No server secret

Klout needs **no secret key** in Lovable. The URL and publishable key in
`src/lib/supabase/config.ts` are public by design; everything privileged
happens inside Supabase. If an older `KLOUT_SUPABASE_SECRET_KEY` secret is
still set in Lovable it is unused and can be deleted (and the matching secret
key revoked in the Supabase dashboard).
