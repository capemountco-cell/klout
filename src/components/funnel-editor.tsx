import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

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
import { createFunnel, previewSteps, updateFunnel } from "@/lib/goals.functions";
import {
  STEP_OPERATORS,
  STEP_OPERATOR_LABELS,
  formatCount,
  validateStep,
  type StepKind,
  type StepOperator,
} from "@/lib/metrics";
import { cn } from "@/lib/utils";

export type EditorStep = {
  kind: StepKind;
  operator: StepOperator;
  value: string;
  label?: string | null;
};

export type EditorFunnel = {
  id: string;
  name: string;
  steps: EditorStep[];
};

const BLANK: EditorStep = { kind: "path", operator: "equals", value: "" };

const DEFAULT_STEPS: EditorStep[] = [
  { kind: "path", operator: "equals", value: "/" },
  { kind: "path", operator: "starts_with", value: "/checkout" },
  { kind: "event", operator: "equals", value: "purchase" },
];

export function FunnelEditor({
  open,
  onOpenChange,
  siteId,
  funnel,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteId: string;
  /** Present when editing an existing funnel, absent when creating one. */
  funnel?: EditorFunnel | null;
  onSaved: () => void;
}) {
  const add = useServerFn(createFunnel);
  const update = useServerFn(updateFunnel);
  const preview = useServerFn(previewSteps);

  const [name, setName] = useState(funnel?.name ?? "Checkout funnel");
  const [steps, setSteps] = useState<EditorStep[]>(funnel?.steps ?? DEFAULT_STEPS);

  useEffect(() => {
    if (!open) return;
    setName(funnel?.name ?? "Checkout funnel");
    setSteps(funnel?.steps?.length ? funnel.steps : DEFAULT_STEPS);
  }, [open, funnel]);

  const errors = useMemo(
    () => steps.map((s) => validateStep(s.operator, s.value)),
    [steps],
  );
  const filled = steps.filter((s) => s.value.trim());
  const valid = name.trim().length > 0 && filled.length >= 2 && errors.every((e) => e === null);

  // Debounced live preview so a step is never saved blind.
  const [debounced, setDebounced] = useState(steps);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(steps), 500);
    return () => clearTimeout(timer);
  }, [steps]);

  const previewQuery = useQuery({
    queryKey: ["funnel-preview", siteId, JSON.stringify(debounced)],
    queryFn: () =>
      preview({
        data: {
          siteId,
          days: 30,
          steps: debounced
            .filter((s) => s.value.trim())
            .map((s) => ({ kind: s.kind, operator: s.operator, value: s.value.trim() })),
        },
      }),
    enabled:
      open &&
      Boolean(siteId) &&
      debounced.some((s) => s.value.trim()) &&
      debounced.every((s) => !s.value.trim() || validateStep(s.operator, s.value) === null),
    staleTime: 30_000,
  });

  const save = useMutation({
    mutationFn: () => {
      const payloadSteps = filled.map((s) => ({
        kind: s.kind,
        operator: s.operator,
        value: s.value.trim(),
        label: s.label?.trim() || `${s.kind === "event" ? "Event" : "Page"}: ${s.value.trim()}`,
      }));
      return funnel
        ? update({ data: { id: funnel.id, name: name.trim(), steps: payloadSteps } })
        : add({ data: { siteId, name: name.trim(), steps: payloadSteps } });
    },
    onSuccess: () => {
      onOpenChange(false);
      onSaved();
      toast.success(funnel ? "Funnel updated" : "Funnel created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function patch(index: number, next: Partial<EditorStep>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...next } : s)));
  }

  function move(index: number, direction: -1 | 1) {
    setSteps((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item!);
      return copy;
    });
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>{funnel ? "Edit funnel" : "New funnel"}</DrawerTitle>
          <DrawerDescription>
            Steps are ordered: a visitor reaches step 3 only after matching steps 1 and 2, in order.
          </DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <div className="space-y-1.5">
            <Label htmlFor="fn-name">Name</Label>
            <Input
              id="fn-name"
              className="h-11"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {steps.map((step, i) => {
            const error = errors[i];
            const stat = previewQuery.data?.[i];
            return (
              <div key={i} className="space-y-2 rounded-xl border border-hairline p-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-muted-foreground">Step {i + 1}</span>
                  <div className="flex items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      aria-label={`Move step ${i + 1} up`}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      disabled={i === steps.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label={`Move step ${i + 1} down`}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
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
                </div>

                <div className="flex gap-1.5">
                  {(["path", "event"] as const).map((kind) => (
                    <button
                      key={kind}
                      onClick={() => patch(i, { kind })}
                      aria-pressed={step.kind === kind}
                      className={cn(
                        "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium",
                        step.kind === kind
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-hairline text-muted-foreground",
                      )}
                    >
                      {kind === "path" ? "Page" : "Event"}
                    </button>
                  ))}
                </div>

                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {STEP_OPERATORS.map((op) => (
                    <button
                      key={op}
                      onClick={() => patch(i, { operator: op })}
                      aria-pressed={step.operator === op}
                      className={cn(
                        "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium",
                        step.operator === op
                          ? "border-foreground bg-foreground text-background"
                          : "border-hairline text-muted-foreground",
                      )}
                    >
                      {STEP_OPERATOR_LABELS[op]}
                    </button>
                  ))}
                </div>

                <Input
                  className="h-11 font-mono"
                  value={step.value}
                  placeholder={step.kind === "event" ? "purchase" : "/checkout"}
                  aria-label={`Step ${i + 1} value`}
                  aria-invalid={Boolean(error)}
                  onChange={(e) => patch(i, { value: e.target.value })}
                />

                {error ? (
                  <p className="text-[11px] font-medium text-destructive">{error}</p>
                ) : stat ? (
                  <p className="text-[11px] text-muted-foreground">
                    {stat.hits > 0
                      ? `${formatCount(stat.visitors)} visitors · ${formatCount(stat.hits)} matches in the last 30 days`
                      : "No matches in the last 30 days — check the value before saving."}
                    {stat.samples.length > 0 ? ` · e.g. ${stat.samples.slice(0, 2).join(", ")}` : ""}
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    {previewQuery.isFetching ? "Checking recent traffic…" : "\u00a0"}
                  </p>
                )}
              </div>
            );
          })}

          <Button
            variant="outline"
            className="h-11 w-full"
            disabled={steps.length >= 10}
            onClick={() => setSteps((prev) => [...prev, { ...BLANK }])}
          >
            <Plus className="size-4" /> Add step
          </Button>

          <Button
            className="h-11 w-full"
            disabled={!valid || save.isPending}
            onClick={() => save.mutate()}
          >
            {funnel ? "Save changes" : "Create funnel"}
          </Button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
