import { createFileRoute, Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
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
  ["Revenue per visitor", "Every channel ranked by the money it actually produced."],
  ["First & last-touch", "Switch attribution models without re-instrumenting anything."],
  ["Insights & live", "See the exact chronological path each buyer took to checkout and watch visitors and purchases land in real time."],
] as const;

function Landing() {
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex max-w-3xl flex-col px-5 pb-16 pt-[calc(2rem+env(safe-area-inset-top))]">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
            {brand.mark}
          </span>
          <span className="text-sm font-semibold tracking-tight">{brand.name}</span>
        </div>

        <h1 className="mt-12 text-[34px] font-semibold leading-[1.1] tracking-tight">
          Analytics that answers one question: what made money?
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">{brand.description}</p>

        <p className="mt-3 text-xs text-muted-foreground">
          No account, no email — it just works in this browser.
        </p>

        <div className="mt-7 flex gap-3">
          <Button asChild className="h-12 flex-1 text-base">
            <Link to="/onboarding">Get started</Link>
          </Button>
        </div>

        <Link
          to="/auth"
          className="mt-4 text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Already have a handle and PIN? Restore your workspace
        </Link>

        <div className="mt-12 space-y-3">
          {POINTS.map(([title, body]) => (
            <div key={title} className="rounded-2xl border border-hairline bg-surface p-4">
              <h2 className="text-sm font-semibold">{title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
