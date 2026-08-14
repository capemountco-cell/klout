import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { getFunnels, getGoals } from "@/lib/analytics.functions";
import {
  createFunnel,
  createGoal,
  deleteFunnel,
  deleteGoal,
  listDefinitions,
} from "@/lib/goals.functions";
import { formatCount, formatDuration, formatPct } from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

/** Step types offered in the builder, mapped onto the stored path/event kinds. */
const STEP_TYPES = [
  { id: "page", label: "Page", kind: "path" as const, placeholder: "/checkout" },
  { id: "event", label: "Event", kind: "event" as const, placeholder: "add_to_cart" },
  { id: "signup", label: "Signup", kind: "event" as const, placeholder: "signup" },
  { id: "download", label: "Download", kind: "event" as const, placeholder: "download" },
  { id: "goal", label: "Goal", kind: "event" as const, placeholder: "goal_completed" },
  { id: "purchase", label: "Purchase", kind: "event" as const, placeholder: "purchase" },
] as const;

type StepType = (typeof STEP_TYPES)[number]["id"];
type BuilderStep = { type: StepType; value: string };

export function FunnelsView() {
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
  const siteId = scope.siteId ?? "";
  const readOnly = scope.workspace.isDemo;

  const [funnelSheet, setFunnelSheet] = useState(false);
  const [goalSheet, setGoalSheet] = useState(false);
  const [funnelName, setFunnelName] = useState("Checkout funnel");
  const [steps, setSteps] = useState<BuilderStep[]>([
    { type: "page", value: "/" },
    { type: "page", value: "/checkout" },
    { type: "page", value: "/thank-you" },
  ]);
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
            .filter((s) => s.value.trim())
            .map((s) => ({
              kind: STEP_TYPES.find((t) => t.id === s.type)!.kind,
              value: s.value.trim(),
              label: `${STEP_TYPES.find((t) => t.id === s.type)!.label}: ${s.value.trim()}`,
            })),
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
    <>
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Saved funnels</SectionTitle>
        <Button
          size="sm"
          variant="outline"
          className="mt-4 min-h-11"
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
                      {funnel.medianCompletionSeconds > 0
                        ? ` · ${formatDuration(funnel.medianCompletionSeconds)} median completion`
                        : ""}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 shrink-0"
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
                        <p className="shrink-0 text-xs tabular-nums">{formatCount(step.entered)}</p>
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

                {funnel.byDevice.length > 0 || funnel.bySource.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SplitList title="By device" rows={funnel.byDevice} />
                    <SplitList title="By source" rows={funnel.bySource} />
                  </div>
                ) : null}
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
          className="mt-4 min-h-11"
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
                    className="size-9"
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
          <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="space-y-1.5">
              <Label htmlFor="fn-name">Name</Label>
              <Input
                id="fn-name"
                className="h-11"
                value={funnelName}
                onChange={(e) => setFunnelName(e.target.value)}
              />
            </div>
            {steps.map((step, i) => {
              const type = STEP_TYPES.find((t) => t.id === step.type)!;
              return (
                <div key={i} className="space-y-1.5 rounded-xl border border-hairline p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Step {i + 1}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      disabled={steps.length <= 2}
                      onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={`Remove step ${i + 1}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                    {STEP_TYPES.map((t) => (
                      <button
                        key={t.id}
                        onClick={() =>
                          setSteps((prev) =>
                            prev.map((s, idx) =>
                              idx === i
                                ? {
                                    type: t.id,
                                    value: s.value && s.type === t.id ? s.value : t.placeholder,
                                  }
                                : s,
                            ),
                          )
                        }
                        className={cn(
                          "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium",
                          step.type === t.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-hairline text-muted-foreground",
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <Input
                    className="h-11 font-mono"
                    value={step.value}
                    placeholder={type.placeholder}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((s, idx) => (idx === i ? { ...s, value: e.target.value } : s)),
                      )
                    }
                  />
                </div>
              );
            })}
            <Button
              variant="outline"
              className="h-11 w-full"
              disabled={steps.length >= 10}
              onClick={() => setSteps((prev) => [...prev, { type: "page", value: "" }])}
            >
              <Plus className="size-4" /> Add step
            </Button>
            <Button
              className="h-11 w-full"
              disabled={
                saveFunnel.isPending ||
                !funnelName.trim() ||
                steps.filter((s) => s.value.trim()).length < 2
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
    </>
  );
}

function SplitList({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; entered: number; completed: number; conversionRate: number }[];
}) {
  if (rows.length === 0) return null;
  return (
    <div className="rounded-xl border border-hairline p-2.5">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {title}
      </p>
      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate">{row.key}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formatCount(row.completed)}/{formatCount(row.entered)} ·{" "}
              {formatPct(row.conversionRate, 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
