import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BarChart3, Check, ShieldCheck, Zap } from "lucide-react";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { Card, Loading } from "@/components/data-bits";
import {
  ConnectGoogleButton,
  GaPropertyPicker,
  GoogleMark,
  useGoogleStatus,
} from "@/components/google-connect";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: pageTitle("Setup guide") },
      {
        name: "description",
        content: "Connect Google Analytics, pick your properties and see your data in seconds.",
      },
      { property: "og:title", content: pageTitle("Setup guide") },
      {
        property: "og:description",
        content: "Two steps from Google Analytics to a clearer dashboard.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OnboardingPage,
});

function OnboardingPage() {
  const navigate = useNavigate();
  const status = useGoogleStatus();
  const connected = status.data?.state === "connected";

  return (
    <AppShell title="Setup" subtitle="Connect Google Analytics" showScope={false}>
      <Steps current={connected ? 1 : 0} />

      {status.isPending ? (
        <Loading rows={2} />
      ) : status.data?.state === "unavailable" ? (
        <Card className="space-y-2">
          <p className="text-sm font-semibold">Google sign-in isn't ready on this server</p>
          <p className="text-sm text-muted-foreground">{status.data.reason}</p>
        </Card>
      ) : !connected ? (
        <Card className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-muted">
              <GoogleMark className="size-6" />
            </span>
            <div>
              <p className="text-sm font-semibold">Connect Google Analytics</p>
              <p className="text-xs text-muted-foreground">
                Read-only access. Nothing to install on your sites.
              </p>
            </div>
          </div>
          <ul className="space-y-2 text-sm">
            <Point icon={<ShieldCheck className="size-4" />}>
              We only ask to <em>view</em> your Analytics data. We can't change settings or
              tracking.
            </Point>
            <Point icon={<BarChart3 className="size-4" />}>
              The numbers are Google's own, so they match what you see in Google Analytics.
            </Point>
            <Point icon={<Zap className="size-4" />}>
              Every property you add gets revenue, traffic, live and insight views right away.
            </Point>
          </ul>
          <ConnectGoogleButton
            className="h-12 w-full text-base"
            returnTo="/onboarding"
            label="Continue with Google"
          />
        </Card>
      ) : (
        <Card className="space-y-3">
          <div>
            <p className="text-sm font-semibold">Pick the properties to bring in</p>
            <p className="text-xs text-muted-foreground">
              {status.data?.state === "connected" && status.data.email
                ? `Showing GA4 properties ${status.data.email} can view.`
                : "Showing the GA4 properties this Google account can view."}
            </p>
          </div>
          <GaPropertyPicker onDone={() => void navigate({ to: "/stats" })} />
        </Card>
      )}
    </AppShell>
  );
}

function Steps({ current }: { current: number }) {
  const steps = ["Connect Google", "Pick properties"];
  return (
    <ol className="mb-4 flex items-center gap-2">
      {steps.map((label, i) => (
        <li key={label} className="flex flex-1 items-center gap-2">
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
              i < current
                ? "bg-positive text-primary-foreground"
                : i === current
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {i < current ? <Check className="size-3.5" /> : i + 1}
          </span>
          <span
            className={cn(
              "truncate text-xs font-medium",
              i === current ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Point({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-muted-foreground">
      <span className="mt-0.5 text-foreground">{icon}</span>
      <span>{children}</span>
    </li>
  );
}
