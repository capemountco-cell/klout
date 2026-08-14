import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Card, SectionTitle } from "@/components/data-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { brand, pageTitle } from "@/lib/brand";
import { createFunnel, createGoal, getSiteStatus } from "@/lib/goals.functions";
import { formatMoney } from "@/lib/metrics";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { createSite } from "@/lib/workspace.functions";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: pageTitle("Setup guide") },
      {
        name: "description",
        content: "Create your first site, set a goal and funnel, then install the tracker.",
      },
      { property: "og:title", content: pageTitle("Setup guide") },
      { property: "og:description", content: "Four steps from zero to live revenue tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OnboardingPage,
});

const STEPS = ["Site", "Goal", "Funnel", "Install"] as const;

function OnboardingPage() {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);

  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [site, setSite] = useState<{ id: string; publicKey: string; secret: string } | null>(null);

  const [goalName, setGoalName] = useState("Purchase completed");
  const [goalValue, setGoalValue] = useState("/thank-you");
  const [goalDone, setGoalDone] = useState(false);

  const [funnelName, setFunnelName] = useState("Checkout funnel");
  const [steps, setSteps] = useState<string[]>(["/", "/product", "/checkout", "/thank-you"]);
  const [funnelDone, setFunnelDone] = useState(false);

  const addSite = useServerFn(createSite);
  const addGoal = useServerFn(createGoal);
  const addFunnel = useServerFn(createFunnel);
  const fetchStatus = useServerFn(getSiteStatus);

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const snippet = site
    ? `<script defer src="${origin}${brand.trackerFile}" data-key="${site.publicKey}"></script>`
    : "";

  const siteMutation = useMutation({
    mutationFn: () => addSite({ data: { name, domain, currency: "USD", timezone: "UTC" } }),
    onSuccess: (result) => {
      setSite({ id: result.siteId, publicKey: result.publicKey, secret: result.secret });
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
      scope.setSiteIds([result.siteId]);
      setStep(1);
      toast.success("Site created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const goalMutation = useMutation({
    mutationFn: () =>
      addGoal({
        data: {
          siteId: site!.id,
          name: goalName,
          rules: [{ matchType: "path", operator: "equals", value: goalValue }],
        },
      }),
    onSuccess: () => {
      setGoalDone(true);
      setStep(2);
      toast.success("Goal saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const funnelMutation = useMutation({
    mutationFn: () =>
      addFunnel({
        data: {
          siteId: site!.id,
          name: funnelName,
          steps: steps
            .map((s) => s.trim())
            .filter(Boolean)
            .map((value) => ({ kind: "path" as const, value })),
        },
      }),
    onSuccess: () => {
      setFunnelDone(true);
      setStep(3);
      toast.success("Funnel saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const status = useQuery({
    queryKey: ["site-status", site?.id],
    queryFn: () => fetchStatus({ data: { siteId: site!.id } }),
    enabled: Boolean(site) && step === 3,
    refetchInterval: 5_000,
  });

  function copy(text: string) {
    void navigator.clipboard.writeText(text);
    toast.success("Copied");
  }

  return (
    <AppShell title="Setup guide" subtitle="Four steps to live revenue" showScope={false}>
      <div className="mb-4 flex items-center gap-1.5">
        {STEPS.map((label, i) => (
          <div key={label} className="flex flex-1 flex-col gap-1.5">
            <div
              className={cn(
                "h-1 rounded-full",
                i <= step ? "bg-positive" : "bg-muted",
              )}
            />
            <span
              className={cn(
                "text-[10px] font-medium uppercase tracking-wider",
                i === step ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {label}
            </span>
          </div>
        ))}
      </div>

      {step === 0 ? (
        <Card className="space-y-3">
          <div>
            <p className="text-sm font-semibold">Name your first site</p>
            <p className="mt-1 text-xs text-muted-foreground">
              A site is one website or store. You can add more later.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-name">Site name</Label>
            <Input
              id="ob-name"
              className="h-11"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Store"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-domain">Domain</Label>
            <Input
              id="ob-domain"
              className="h-11"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="acme.com"
              inputMode="url"
            />
          </div>
          <Button
            className="h-11 w-full"
            disabled={!name.trim() || siteMutation.isPending}
            onClick={() => siteMutation.mutate()}
          >
            Create site and continue
          </Button>
        </Card>
      ) : null}

      {step === 1 ? (
        <Card className="space-y-3">
          <div>
            <p className="text-sm font-semibold">Set your first goal</p>
            <p className="mt-1 text-xs text-muted-foreground">
              A goal is the page that means success — usually your thank-you page.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-goal">Goal name</Label>
            <Input
              id="ob-goal"
              className="h-11"
              value={goalName}
              onChange={(e) => setGoalName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-goal-path">Path equals</Label>
            <Input
              id="ob-goal-path"
              className="h-11 font-mono"
              value={goalValue}
              onChange={(e) => setGoalValue(e.target.value)}
              placeholder="/thank-you"
            />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11" onClick={() => setStep(2)}>
              Skip
            </Button>
            <Button
              className="h-11 flex-1"
              disabled={!goalName.trim() || !goalValue.trim() || goalMutation.isPending}
              onClick={() => goalMutation.mutate()}
            >
              Save goal
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card className="space-y-3">
          <div>
            <p className="text-sm font-semibold">Build your first funnel</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Ordered steps. A visitor counts for a step only after matching every step before it.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-funnel">Funnel name</Label>
            <Input
              id="ob-funnel"
              className="h-11"
              value={funnelName}
              onChange={(e) => setFunnelName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            {steps.map((value, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-muted-foreground">
                  {i + 1}
                </span>
                <Input
                  className="h-11 font-mono"
                  value={value}
                  onChange={(e) =>
                    setSteps((prev) => prev.map((s, idx) => (idx === i ? e.target.value : s)))
                  }
                  placeholder="/checkout"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9 shrink-0"
                  disabled={steps.length <= 2}
                  onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              className="h-10 w-full"
              disabled={steps.length >= 10}
              onClick={() => setSteps((prev) => [...prev, ""])}
            >
              <Plus className="size-4" /> Add step
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11" onClick={() => setStep(3)}>
              Skip
            </Button>
            <Button
              className="h-11 flex-1"
              disabled={
                steps.filter((s) => s.trim()).length < 2 ||
                !funnelName.trim() ||
                funnelMutation.isPending
              }
              onClick={() => funnelMutation.mutate()}
            >
              Save funnel
            </Button>
          </div>
        </Card>
      ) : null}

      {step === 3 && site ? (
        <>
          <Card className="space-y-3">
            <div>
              <p className="text-sm font-semibold">Install the tracker</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Paste this before <code className="rounded bg-muted px-1">&lt;/head&gt;</code> on
                every page of {domain || name}.
              </p>
            </div>
            <button
              className="flex w-full items-start gap-2 rounded-xl bg-muted p-3 text-left font-mono text-[11px] leading-relaxed"
              onClick={() => copy(snippet)}
            >
              <Copy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="break-all">{snippet}</span>
            </button>
            <div>
              <p className="text-xs font-semibold">Server secret (shown once)</p>
              <button
                className="mt-1 w-full break-all rounded-xl bg-muted p-3 text-left font-mono text-[11px]"
                onClick={() => copy(site.secret)}
              >
                {site.secret}
              </button>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Send purchases from your backend to{" "}
                <code className="rounded bg-muted px-1">{origin}/api/public/revenue</code> with the{" "}
                <code className="rounded bg-muted px-1">x-revenue-secret</code> header.
              </p>
            </div>
          </Card>

          <SectionTitle hint="checks every 5s">Live status</SectionTitle>
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "size-2.5 rounded-full",
                  status.data?.live ? "animate-pulse bg-positive" : "bg-muted-foreground/40",
                )}
              />
              <p className="text-sm font-medium">
                {status.data?.live
                  ? "Receiving events"
                  : status.data?.eventsTotal
                    ? "Installed — waiting for new events"
                    : "Waiting for the first event…"}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-muted p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Events</p>
                <p className="text-lg font-semibold tabular-nums">
                  {status.data?.eventsTotal ?? 0}
                </p>
              </div>
              <div className="rounded-xl bg-muted p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Last 30m
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {status.data?.eventsLast30Min ?? 0}
                </p>
              </div>
              <div className="rounded-xl bg-muted p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Revenue
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {formatMoney(
                    status.data?.revenueMinor ?? 0,
                    status.data?.purchases[0]?.currency ?? "USD",
                    { compact: true },
                  )}
                </p>
              </div>
            </div>
            {status.data?.recent.length ? (
              <div className="divide-y divide-hairline rounded-xl border border-hairline">
                {status.data.recent.slice(0, 5).map((e, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="truncate text-xs">{e.label}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {new Date(e.at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <Button
              className="h-11 w-full"
              disabled={!status.data?.eventsTotal}
              onClick={() => navigate({ to: "/dashboard" })}
            >
              <Check className="size-4" /> Finish setup
            </Button>
            <button
              className="w-full text-center text-xs text-muted-foreground underline-offset-4 hover:underline"
              onClick={() => navigate({ to: "/dashboard" })}
            >
              I'll install it later
            </button>
          </Card>

          <p className="mt-4 text-center text-[11px] text-muted-foreground">
            {goalDone ? "Goal saved · " : ""}
            {funnelDone ? "Funnel saved" : "No funnel yet"}
          </p>
        </>
      ) : null}

      {step === 3 && !site ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            Create a site first to get your install snippet.
          </p>
          <Button className="mt-3 h-11 w-full" onClick={() => setStep(0)}>
            Back to step 1
          </Button>
        </Card>
      ) : null}
    </AppShell>
  );
}
