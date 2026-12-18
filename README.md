# Klout

Klout is a clearer dashboard on top of **Google Analytics 4**. Connect a Google
account with read-only access, pick your GA4 properties, and every screen
(revenue, stats, live, portfolio, insights, share links) reads live from the
GA4 Data API. Nothing is installed on your sites.

## Setting up Google sign-in (one time)

1. In [Google Cloud Console](https://console.cloud.google.com/), create or pick a project.
2. **APIs & Services → Library**: enable **Google Analytics Data API** and
   **Google Analytics Admin API**.
3. **APIs & Services → OAuth consent screen**: choose *External*, fill in the
   app name and support email, and add the scope
   `https://www.googleapis.com/auth/analytics.readonly`. While the app is in
   *Testing*, add your own Google account under *Test users* (up to 100).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   type *Web application*. Under *Authorized redirect URIs* add one entry per
   address the app is served from, each ending in
   `/api/public/google/callback`, for example:
   - `https://<your-project>.lovable.app/api/public/google/callback`
   - `https://id-preview--<project-id>.lovable.app/api/public/google/callback`
   - your custom domain, if you have one
5. Add the client's ID and secret to the project's secrets (Lovable → Cloud →
   Secrets) as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Optionally set
   `GOOGLE_REDIRECT_URI` to force one exact redirect URI.
6. Apply the migration `supabase/migrations/20261218120000_google_analytics_layer.sql`
   (it is idempotent). It adds `sites.ga_property_id` and the
   `google_connections` table, which only server code can read.

Opening the app to the public (beyond 100 test users) needs Google's OAuth app
verification, because Analytics read access is a *sensitive* scope.

## How it works

- `src/lib/ga4.server.ts`: OAuth (signed state, offline refresh tokens),
  Data/Admin API calls, a short in-memory report cache and a concurrency limit.
- `src/lib/ga4-reports.server.ts`: maps GA4 reports onto the shapes the
  screens already use. Unit tested in `src/lib/ga4.test.ts`.
- `src/lib/sources.server.ts`: routes each selected site to GA4 or, for the
  demo workspace and unlinked older sites, to the original first-party tracker
  tables.
- GA4 has no exit pages, JS errors, Web Vitals, unique devices, median visit
  length or per-purchase journeys, so those panels are hidden for GA sites
  instead of showing zeros. Funnels point to GA's Funnel exploration.
- Revenue figures need the site to send GA4 ecommerce `purchase` events.

---

## Original product brief

Build the production-minded V0.1 foundation for a mobile-first, revenue-first web analytics platform.

This is an actual application—not a landing-page mockup or collection of hard-coded charts.

WORKING IDENTITY

Use “Revenue” as a temporary wordmark. Do not invent a permanent brand identity yet. Centralize all branding and theme tokens so the name, icon, colors, and metadata can be replaced later.

PRODUCT PROMISE

Help operators answer three questions immediately:

What produced revenue?

Where is revenue being lost?

What should I do next?

The platform should combine:

The revenue attribution and growth focus of https://datafa.st

The clean, highly usable mobile dashboard patterns of https://trysonex.com

The fast, compact, touch-friendly operational feeling of the Fameboy admin panel

Create an original interface. Do not copy either reference’s branding, layout, copy, or proprietary assets.

If uploaded references are available, only use the Sonex analytics dashboard screenshots. Ignore unrelated tree, car, platformer, and game artwork.

FOUNDATION

Use the existing project stack when sound. For a blank project, use:

React

TypeScript

Tailwind

Supabase authentication, Postgres, RLS, and Edge Functions

A lightweight charting library

Minimal dependencies

Centralized typed data services and metric calculations

Before modifying an existing project, audit its routes, components, dependencies, schema, and responsive behavior. Preserve anything structurally sound.

MULTI-SITE WORKSPACE

Users must be able to:

Create and manage an unlimited number of websites

Add one or multiple custom tags to each website

Create, rename, recolor, and delete tags

Search sites by name or domain

Filter all analytics by site or tag

Select “All sites” for a portfolio-wide view

See installation and last-event status for every site

Edit a site’s name, domain, timezone, currency, tags, and allowed hostnames

Do not enforce a website-count limit. Track monthly event usage internally so future fair-use and pricing controls can be added safely.

Use URL-based state for selected scope, date range, and attribution model so filtered views can be bookmarked and shared. Persist the last selection for each user.

CORE REVENUE METRICS

Revenue must lead the dashboard. Display:

Attributed revenue

Revenue per visitor: attributed revenue ÷ unique visitors

Paying customers

Visitor-to-customer conversion rate

Purchases

Average order value

Average customer LTV

Revenue trend versus the previous comparable period

Traffic metrics such as visitors, sessions, views, bounce rate, and duration are supporting context—not the primary hierarchy.

Store monetary amounts as integer minor units and never silently aggregate different currencies.

ATTRIBUTION

Implement two transparent V0.1 attribution models:

First touch

Last non-direct touch, selected by default with a 30-day lookback

Direct visits must not overwrite a known non-direct source.

Capture:

Source, medium, campaign, term, and content

Referrer

Landing page

First-touch and latest-touch timestamps

Anonymous visitor ID

Session ID

Identified external customer ID when supplied

Revenue amount, currency, external order ID, and timestamp

Every screen using attribution must show the active model and offer a short explanation.

DASHBOARD AREAS

Overview

Show a prominent revenue total, RPV, paying customers, conversion rate, AOV, comparison deltas, and a chart switcher for revenue, visitors, and conversions.

Below that, show acquisition sources ranked by revenue by default and a short “Growth opportunities” section.

Insights

Create a prioritized feed of evidence-backed opportunities such as:

A source with materially higher RPV but low traffic share

A funnel step with abnormal drop-off

A landing page with strong conversion performance

A customer segment with above-average LTV

A campaign generating traffic but no paying customers

Each insight must include:

Finding

Supporting numbers

Date range

Sample size

Confidence level

Estimated opportunity

One specific recommended action

Use deterministic analytical rules in V0.1. Do not add an LLM dependency yet. Never claim causation from correlation, and do not generate recommendations below minimum sample thresholds.

Acquisition and Revenue

Provide sortable source, campaign, referrer, landing-page, country, and device breakdowns.

For every row show the metrics that matter:

Visitors

Conversions

Conversion rate

Revenue

RPV

Customer LTV when available

On phones, turn wide tables into ranked stacked cards rather than horizontal scrolling.

Goals and Funnels

Allow goals based on:

Page/path match

Custom event

Signup

Download

Purchase

Provide a simple ordered funnel builder using pages, events, or goals. Show users entering each step, step conversion, overall conversion, and drop-off.

Journeys

Show privacy-conscious visitor journeys as chronological event timelines:

Initial source

Landing page

Pages viewed

Goals completed

Purchase

Revenue

Time between steps

Use anonymous identifiers by default. Never display or require raw emails.

Realtime

Show active visitors, recent pageviews, live goals, live purchases, revenue in the current session, top live pages, and top referrers. Refresh efficiently without causing full-page rerenders.

Websites and Tags

Create a fast portfolio management screen with:

Search

Tag filter chips

Site status

Current-period visitors and revenue

Installation status

Add website flow

Bulk tag assignment where practical

The Add Website flow should be a mobile bottom sheet and desktop dialog.

Settings and Installation

Generate a unique installation snippet for every website, with copy feedback and framework-neutral instructions.

Show:

Tracking status

Last event received

Allowed domains

Timezone

Currency

Data controls

Site tags

Server-side revenue API instructions

TRACKING FOUNDATION

Create a lightweight tracker and secure ingestion endpoint.

The tracker should:

Automatically record initial pageviews

Detect SPA navigation without duplicate views

Capture UTMs, referrer, landing page, device context, and session

Support custom event tracking

Support an identify call using an external opaque customer ID

Use a first-party pseudonymous identifier

Never fingerprint users

Respect Do Not Track when enabled

Avoid collecting raw IP addresses or unnecessary personal data

Revenue must be submitted through a protected server-to-server endpoint with a separate secret—not trusted directly from public browser code.

Requirements:

No direct public inserts into Supabase tables

Domain allow-list validation

Rate limiting

Idempotency for events and purchases

Append-only raw event storage

Server timestamps

Usage counters

RLS scoped by workspace

No service-role secret exposed in the frontend

DATA MODEL

Create clean migrations for at least:

profiles

workspaces

workspace_members

sites

tags

site_tags

tracking_keys

visitors

sessions

events

customers

purchases

goals

goal_rules

funnels

funnel_steps

insights

usage_counters

Seed one polished demo workspace with several sites, tags, traffic sources, journeys, funnels, and revenue events. Keep seed/demo data isolated from production accounts.

MOBILE UX

Treat 390px iPhone width as the primary design surface.

Use:

White or very light neutral canvas

Near-black typography

Restrained green for revenue, positive movement, and live status

Thin borders

Compact cards

Strong numeric hierarchy

Tabular numerals

Geist or a similarly clean sans-serif

Subtle motion only

44px minimum touch targets

Visible focus states

WCAG AA contrast

Full safe-area support

Create a fixed mobile navigation dock with:

Current site/tag scope switcher

Overview

Insights

Funnels

More

Place secondary destinations inside the More sheet. Use a conventional sidebar on desktop.

Ensure:

No horizontal page overflow

Bottom navigation never obscures content

Charts work at 320, 375, 390, and 430px

Tables transform into mobile cards

Filters remain usable with one thumb

Loading, empty, error, disconnected, and awaiting-first-event states are designed

Reduced-motion preferences are respected

Avoid gradients, glassmorphism, oversized illustrations, excessive shadows, decorative dashboards, and vanity metric overload.

DO NOT BUILD YET

Do not add:

Billing or pricing plans

Stripe OAuth

Shopify or Google integrations

Team invitations

Session replay

Heatmaps

Ad-platform integrations

Cross-site visitor identity

Machine-learning predictions

A large marketing website

Do not create dead integration buttons or pretend unavailable connections are working.

QUALITY AND HANDOFF

Include:

Supabase migrations and RLS policies

Edge Functions for ingestion and protected revenue events

Tracker source

Deterministic demo seed

Reusable metric utilities

Unit tests for RPV, conversion rate, funnel ordering, purchase idempotency, and first/last-touch attribution

A concise architecture and Claude Code handoff document

Success means a user can sign in, create multiple sites, organize them with tags, filter the portfolio, install the tracker, receive real events, define a goal and funnel, inspect a journey, submit a protected test purchase, and see revenue attribution update correctly on a phone.

Build this complete V0.1 foundation now. At the end, report what is functional, what requires a Supabase connection or secret, and any remaining production risks. Do not expand the scope.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://kloutt.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/788d2f80-804e-49e2-b86e-ec02e426b498).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
