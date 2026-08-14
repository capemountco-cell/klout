import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { Card, Loading, SectionTitle } from "@/components/data-bits";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pageTitle } from "@/lib/brand";
import { getFunnels, getGoals } from "@/lib/analytics.functions";
import {
  createFunnel,
  createGoal,
  deleteFunnel,
  deleteGoal,
  listDefinitions,
} from "@/lib/goals.functions";
import { formatCount, formatPct } from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/funnels")({
  head: () => ({
    meta: [
      { title: pageTitle("Goals & funnels") },
      {
        name: "description",
        content: "Build ordered funnels and track goal completions, drop-off and conversion.",
      },
      { property: "og:title", content: pageTitle("Goals & funnels") },
      { property: "og:description", content: "Where visitors drop off before they buy." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FunnelsPage,
});

function FunnelsPage() {
  const scope = useScope();
  const queryClient = useQueryClient();
  const fetchFunnels = useServerFn(getFunnels);
  const fetchGoals = useServerFn(getGoals);
  const fetchDefs = useServerFn(listDefinitions);
  const addFunnel = useServerFn(createFunnel);
  const addGoal = useServerFn(createGoal);
  const removeFunnel = useServerFn(deleteFunnel);
  const removeGoal = useServerFn(deleteGoal);

  const payload = { siteIds: scope.siteIds, from: scope.from, to: scope.to, model: scope.model };
  const siteId = scope.siteIds[0] ?? "";
  const readOnly = scope.workspace.isDemo;

  const [funnelSheet, setFunnelSheet] = useState(false);
  const [goalSheet, setGoalSheet] = useState(false);
  const [funnelName, setFunnelName] = useState("Checkout funnel");
  const [steps, setSteps] = useState<string[]>(["/", "/checkout", "/thank-you"]);
  const [goalName, setGoalName] = useState("");
  const [goalValue, setGoalValue] = useState("/thank-you");

  const funnels = useQuery({
    queryKey: ["funnels", ...scopeKey(scope)],
    queryFn: () => fetchFunnels({ data: payload }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const goals = useQuery({
    queryKey: ["goals", ...scopeKey(scope)],
    queryFn: () => fetchGoals({ data: payload }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const defs = useQuery({
    queryKey: ["definitions", scope.siteIds.join(",")],
    queryFn: () => fetchDefs({ data: { siteIds: scope.siteIds } }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["funnels"] });
    void queryClient.invalidateQueries({ queryKey: ["goals"] });
    void queryClient.invalidateQueries({ queryKey: ["definitions"] });
  }

  const saveFunnel = useMutation({
    mutationFn: () =>
      addFunnel({
        data: {
          siteId,
          name: funnelName,
          steps: steps
            .map((s) => s.trim())
            .filter(Boolean)
            .map((value) => ({ kind: "path" as const, value })),
        },
      }),
    onSuccess: () => {
      setFunnelSheet(false);
      refresh();
      toast.success("Funnel created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveGoal = useMutation({
    mutationFn: () =>
      addGoal({
        data: {
          siteId,
          name: goalName,
          rules: [{ matchType: "path", operator: "equals", value: goalValue }],
        },
      }),
    onSuccess: () => {
      setGoalSheet(false);
      setGoalName("");
      refresh();
      toast.success("Goal created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const dropFunnel = useMutation({
    mutationFn: (id: string) => removeFunnel({ data: { id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const dropGoal = useMutation({
    mutationFn: (id: string) => removeGoal({ data: { id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell title="Goals & funnels" subtitle="Ordered steps, drop-off and conversion">
      <AttributionNote className="mb-4" />

      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Funnels</SectionTitle>
        <Button
          size="sm"
          variant="outline"
          className="mt-4"
          disabled={readOnly || !siteId}
          onClick={() => setFunnelSheet(true)}
        >
          <Plus className="size-4" /> New
        </Button>
      </div>

      {funnels.isPending ? (
        <Loading rows={2} />
      ) : funnels.data && funnels.data.length > 0 ? (
        <div className="space-y-3">
          {funnels.data.map((funnel) => {
            const overall = funnel.steps[funnel.steps.length - 1]?.overallConversion ?? 0;
            return (
              <Card key={funnel.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{funnel.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Overall conversion {formatPct(overall)} ·{" "}
                      {formatCount(funnel.steps[0]?.entered ?? 0)} entered
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    disabled={readOnly || dropFunnel.isPending}
                    onClick={() => dropFunnel.mutate(funnel.id)}
                    aria-label={`Delete ${funnel.name}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                <div className="space-y-2">
                  {funnel.steps.map((step, i) => (
                    <div key={step.position}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate text-xs font-medium">
                          {step.position}. {step.label}
                        </p>
                        <p className="shrink-0 text-xs tabular-nums">
                          {formatCount(step.entered)}
                        </p>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-positive"
                          style={{ width: `${Math.max(step.overallConversion * 100, 1)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-muted-foreground tabular-nums">
                        {formatPct(step.overallConversion)} of entrants
                        {i > 0
                          ? ` · ${formatPct(step.stepConversion)} step conversion · ${formatPct(step.dropOff)} drop-off`
                          : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <p className="text-sm text-muted-foreground">
            No funnels yet. Create one to see where visitors drop off before buying.
          </p>
        </Card>
      )}

      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Goals</SectionTitle>
        <Button
          size="sm"
          variant="outline"
          className="mt-4"
          disabled={readOnly || !siteId}
          onClick={() => setGoalSheet(true)}
        >
          <Plus className="size-4" /> New
        </Button>
      </div>

      {goals.isPending ? (
        <Loading rows={2} />
      ) : goals.data && goals.data.length > 0 ? (
        <div className="space-y-3">
          {goals.data.map((goal) => {
            const def = defs.data?.goals.find((g) => g.id === goal.id);
            return (
              <Card key={goal.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{goal.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {def?.rules.map((r) => `${r.matchType} ${r.operator} ${r.value}`).join(", ") ??
                      "—"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums">
                      {formatCount(goal.completions)}
                    </p>
                    <p className="text-[10px] text-muted-foreground tabular-nums">
                      {formatPct(goal.conversionRate)} of visitors
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={readOnly || dropGoal.isPending}
                    onClick={() => dropGoal.mutate(goal.id)}
                    aria-label={`Delete ${goal.name}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <p className="text-sm text-muted-foreground">
            No goals yet. A goal is the page or event that means success.
          </p>
        </Card>
      )}

      <Drawer open={funnelSheet} onOpenChange={setFunnelSheet}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>New funnel</DrawerTitle>
            <DrawerDescription>
              Steps are ordered: a visitor reaches step 3 only after matching steps 1 and 2 first.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="space-y-1.5">
              <Label htmlFor="fn-name">Name</Label>
              <Input
                id="fn-name"
                className="h-11"
                value={funnelName}
                onChange={(e) => setFunnelName(e.target.value)}
              />
            </div>
            {steps.map((value, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-muted-foreground">
                  {i + 1}
                </span>
                <Input
                  className="h-11 font-mono"
                  value={value}
                  placeholder="/checkout"
                  onChange={(e) =>
                    setSteps((prev) => prev.map((s, idx) => (idx === i ? e.target.value : s)))
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9 shrink-0"
                  disabled={steps.length <= 2}
                  onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label={`Remove step ${i + 1}`}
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
            <Button
              className={cn("h-11 w-full")}
              disabled={
                saveFunnel.isPending ||
                !funnelName.trim() ||
                steps.filter((s) => s.trim()).length < 2
              }
              onClick={() => saveFunnel.mutate()}
            >
              Create funnel
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={goalSheet} onOpenChange={setGoalSheet}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>New goal</DrawerTitle>
            <DrawerDescription>Count visitors who reach a specific page.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="space-y-1.5">
              <Label htmlFor="goal-name">Name</Label>
              <Input
                id="goal-name"
                className="h-11"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                placeholder="Purchase completed"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="goal-path">Path equals</Label>
              <Input
                id="goal-path"
                className="h-11 font-mono"
                value={goalValue}
                onChange={(e) => setGoalValue(e.target.value)}
              />
            </div>
            <Button
              className="h-11 w-full"
              disabled={saveGoal.isPending || !goalName.trim() || !goalValue.trim()}
              onClick={() => saveGoal.mutate()}
            >
              Create goal
            </Button>
          </div>
        </DrawerContent>
      </Drawer>
    </AppShell>
  );
}
