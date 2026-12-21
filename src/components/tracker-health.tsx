import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, CheckCircle2, CircleAlert, CircleSlash, Moon, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  checkInstallation,
  getTrackerHealth,
  listIngestLog,
  sendTestEvent,
} from "@/lib/tracker.functions";
import { cn } from "@/lib/utils";
import type { TrackerHealth } from "@/lib/tracker-health.server";

type Status = "connected" | "quiet" | "needs_attention" | "not_installed";

const STATUS_META: Record<
  Status,
  { label: string; icon: typeof Activity; className: string; dot: string }
> = {
  connected: {
    label: "Connected",
    icon: CheckCircle2,
    className: "border-positive text-positive",
    dot: "bg-positive",
  },
  quiet: {
    label: "Quiet",
    icon: Moon,
    className: "border-hairline text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  needs_attention: {
    label: "Needs attention",
    icon: CircleAlert,
    className: "border-surge text-surge",
    dot: "bg-surge",
  },
  not_installed: {
    label: "Not installed",
    icon: CircleSlash,
    className: "border-destructive text-destructive",
    dot: "bg-destructive",
  },
};

const OUTCOMES = ["all", "accepted", "rejected"] as const;
const EVENT_TYPES = ["all", "pageview", "custom", "engagement", "error", "vital", "identify"];

export function TrackerHealthCard({ siteId, readOnly }: { siteId: string; readOnly?: boolean }) {
  const health = useServerFn(getTrackerHealth);
  const check = useServerFn(checkInstallation);
  const test = useServerFn(sendTestEvent);
  const [debugOpen, setDebugOpen] = useState(false);

  const query = useQuery({
    queryKey: ["tracker-health", siteId],
    queryFn: () => health({ data: { siteId } }),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const install = useMutation({
    mutationFn: () => check({ data: { siteId } }),
    onSuccess: (result) => {
      if ("rateLimited" in result && result.rateLimited) {
        toast.message("Just checked — try again in a minute.");
        return;
      }
      toast[result.scriptFound && result.keyFound ? "success" : "error"](
        result.detail ?? "Check complete",
      );
      void query.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const ping = useMutation({
    mutationFn: () => test({ data: { siteId } }),
    onSuccess: (result) => {
      toast[result.ok ? "success" : "error"](result.message);
      void query.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const data = query.data;
  const meta = STATUS_META[(data?.status as Status) ?? "quiet"];
  const Icon = meta.icon;

  return (
    <div className="space-y-3 rounded-xl border border-hairline p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold",
              meta.className,
            )}
            role="status"
          >
            <Icon className="size-3.5" aria-hidden />
            {meta.label}
          </span>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            {data?.explanation ?? "Checking tracker status…"}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 shrink-0"
          onClick={() => void query.refetch()}
          aria-label="Refresh tracker health"
        >
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      {data ? (
        <>
          <dl
            className={cn(
              "grid gap-2 text-[11px]",
              data.botFilteredLast24h > 0 ? "grid-cols-4" : "grid-cols-3",
            )}
          >
            <div>
              <dt className="text-muted-foreground">Accepted 24h</dt>
              <dd className="font-semibold tabular-nums">{data.acceptedLast24h}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Rejected 24h</dt>
              <dd className="font-semibold tabular-nums">{data.rejectedLast24h}</dd>
            </div>
            {data.botFilteredLast24h > 0 ? (
              <div>
                <dt className="text-muted-foreground">Bots 24h</dt>
                <dd className="font-semibold tabular-nums">{data.botFilteredLast24h}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-muted-foreground">Version</dt>
              <dd className="font-semibold tabular-nums">{data.trackerVersion ?? "—"}</dd>
            </div>
          </dl>

          <p className="text-[11px] text-muted-foreground">
            {data.lastEventAt
              ? `Last accepted event ${new Date(data.lastEventAt).toLocaleString()}${data.lastPath ? ` · ${data.lastPath}` : ""}`
              : "No accepted events yet."}
            {data.observedHostname ? ` · seen on ${data.observedHostname}` : ""}
          </p>

          {data.nextSteps.length > 0 && data.status !== "connected" ? (
            <ol className="list-decimal space-y-1 pl-4 text-[11px] text-muted-foreground">
              {data.nextSteps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          ) : null}

          {data.rejectionBreakdown.length > 0 ? (
            <ul className="space-y-1.5">
              {data.rejectionBreakdown.slice(0, 3).map((row) => (
                <li key={row.category} className="rounded-lg bg-muted p-2 text-[11px]">
                  <p className="font-medium">
                    {row.label} · {row.count}
                  </p>
                  {row.fix ? <p className="text-muted-foreground">{row.fix}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}

          {data.automated.total > 0 ? <AutomatedTraffic data={data.automated} /> : null}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={readOnly || install.isPending}
              onClick={() => install.mutate()}
            >
              Check installation
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={readOnly || ping.isPending}
              onClick={() => ping.mutate()}
            >
              Send test event
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDebugOpen(true)}>
              Debug log
            </Button>
          </div>

          <p className="text-[10px] text-muted-foreground">
            Test events run through the real pipeline but are flagged diagnostic, so they never
            appear in analytics.
          </p>
        </>
      ) : null}

      <IngestDebugger open={debugOpen} onOpenChange={setDebugOpen} siteId={siteId} />
    </div>
  );
}

function IngestDebugger({
  open,
  onOpenChange,
  siteId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteId: string;
}) {
  const list = useServerFn(listIngestLog);
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]>("all");
  const [eventType, setEventType] = useState("all");
  const [hours, setHours] = useState(24);

  const query = useQuery({
    queryKey: ["ingest-log", siteId, outcome, eventType, hours],
    queryFn: () =>
      list({ data: { siteId, outcome, eventType, errorCategory: "all", hours, limit: 60 } }),
    enabled: open,
    refetchInterval: open ? 15_000 : false,
  });

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>Ingestion debug log</DrawerTitle>
          <DrawerDescription>
            Every accepted and rejected request for this website, with the reason and the fix. No
            payloads, keys or personal data are stored.
          </DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {OUTCOMES.map((o) => (
              <Chip key={o} active={outcome === o} onClick={() => setOutcome(o)}>
                {o === "all" ? "All" : o === "accepted" ? "Accepted" : "Rejected"}
              </Chip>
            ))}
            <span className="w-px shrink-0 bg-hairline" aria-hidden />
            {[1, 24, 168].map((h) => (
              <Chip key={h} active={hours === h} onClick={() => setHours(h)}>
                {h === 1 ? "1h" : h === 24 ? "24h" : "7d"}
              </Chip>
            ))}
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {EVENT_TYPES.map((t) => (
              <Chip key={t} active={eventType === t} onClick={() => setEventType(t)}>
                {t === "all" ? "All types" : t}
              </Chip>
            ))}
          </div>

          {query.isPending ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : (query.data?.length ?? 0) === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No requests matched these filters.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {query.data!.map((row) => (
                <li key={row.id} className="rounded-lg border border-hairline p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 font-semibold",
                        row.accepted ? "text-positive" : "text-destructive",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          row.accepted ? "bg-positive" : "bg-destructive",
                        )}
                        aria-hidden
                      />
                      {row.accepted ? "Accepted" : "Rejected"} · {row.status}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(row.at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-muted-foreground">
                    {row.eventType ?? "unknown"} · {row.path ?? "—"}
                    {row.hostname ? ` · ${row.hostname}` : ""}
                    {row.diagnostic ? " · test" : ""}
                  </p>
                  {row.categoryLabel ? (
                    <p className="mt-0.5 font-medium">{row.categoryLabel}</p>
                  ) : null}
                  {row.detail ? <p className="text-muted-foreground">{row.detail}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-hairline text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function AutomatedTraffic({ data }: { data: TrackerHealth["automated"] }) {
  const rows: [string, { label: string; count: number }[]][] = [
    ["Who", data.clients],
    ["Where", data.countries],
    ["Pages", data.paths],
    ["Came from", data.referrers],
  ];
  return (
    <div className="space-y-2 rounded-lg bg-muted p-2.5 text-[11px]">
      <p className="font-medium">
        Automated traffic · {data.total.toLocaleString()} in 7 days
      </p>
      {data.peakHour ? (
        <p className="text-muted-foreground">
          Busiest hour {new Date(data.peakHour.hour).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}:{" "}
          {data.peakHour.count} hits, mostly{" "}
          {data.peakHour.clients.map((c) => `${c.label} (${c.count})`).join(", ")}.
        </p>
      ) : null}
      <dl className="space-y-1">
        {rows.map(([title, items]) =>
          items.length ? (
            <div key={title} className="flex gap-2">
              <dt className="w-16 shrink-0 text-muted-foreground">{title}</dt>
              <dd className="min-w-0 truncate tabular-nums">
                {items.map((i) => `${i.label} ${i.count}`).join(" · ")}
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      <p className="text-[10px] text-muted-foreground">
        Excluded from visitors and every rate. Other tools often count these as users.
      </p>
    </div>
  );
}
