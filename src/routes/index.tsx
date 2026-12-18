import { createFileRoute, Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import logoAsset from "@/assets/klout-logo.png.asset.json";
import { brand } from "@/lib/brand";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${brand.name} — ${brand.tagline}` },
      { name: "description", content: brand.description },
      { property: "og:title", content: `${brand.name} — ${brand.tagline}` },
      { property: "og:description", content: brand.description },
    ],
  }),
  component: Landing,
});

const POINTS = [
  [
    "Your Google Analytics, clearer",
    "Connect once with read-only access. Nothing to install — the numbers are Google's own.",
  ],
  [
    "Revenue per visitor",
    "Every channel, campaign and landing page ranked by the money it actually produced.",
  ],
  [
    "Insights & live",
    "Plain-language findings on what to fix next, plus realtime visitors across every site.",
  ],
] as const;

function Landing() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <header className="flex shrink-0 items-center justify-center px-5 pb-2 pt-[calc(3rem+env(safe-area-inset-top))]">
        <img src={logoAsset.url} alt={`${brand.name} logo`} className="h-8 w-auto rounded-md" />
      </header>

      <div className="mx-auto flex w-full max-w-3xl min-h-0 flex-1 flex-col justify-center px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <h1 className="text-[clamp(24px,7vw,34px)] font-semibold leading-[1.1] tracking-tight">
          Google Analytics that answers one question: what made money?
        </h1>
        <p className="mt-3 text-[clamp(13px,3.6vw,16px)] leading-snug text-muted-foreground">
          {brand.description}
        </p>

        <p className="mt-2 text-xs text-muted-foreground">
          No account, no email — it just works in this browser.
        </p>

        <div className="mt-4 flex gap-3">
          <Button asChild className="h-12 flex-1 text-base">
            <Link to="/onboarding">Get started</Link>
          </Button>
        </div>

        <Link
          to="/auth"
          className="mt-3 text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Already have a handle and PIN? Restore your workspace
        </Link>

        <div className="mt-5 space-y-2">
          {POINTS.map(([title, body]) => (
            <div key={title} className="rounded-2xl border border-hairline bg-surface p-3">
              <h2 className="text-sm font-semibold">{title}</h2>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
