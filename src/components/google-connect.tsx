import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Info, Link2, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DataNotice, GoogleStatus } from "@/lib/data-source";
import {
  addGaSites,
  disconnectGoogle,
  getGoogleStatus,
  linkSiteToProperty,
  listGaProperties,
  startGoogleConnect,
} from "@/lib/google.functions";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export const GOOGLE_STATUS_KEY = ["google-status"] as const;

export function useGoogleStatus() {
  const fetchStatus = useServerFn(getGoogleStatus);
  return useQuery({
    queryKey: GOOGLE_STATUS_KEY,
    queryFn: () => fetchStatus({ data: undefined }),
    staleTime: 60_000,
  });
}

/** Google's multi-colour "G", drawn inline so it needs no asset. */
export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={cn("size-4", className)}>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

export function ConnectGoogleButton({
  returnTo,
  label = "Connect Google Analytics",
  className,
  size = "default",
}: {
  returnTo?: string;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg";
}) {
  const start = useServerFn(startGoogleConnect);
  const connect = useMutation({
    mutationFn: () =>
      start({
        data: {
          origin: window.location.origin,
          returnTo: returnTo ?? `${window.location.pathname}${window.location.search}`,
        },
      }),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      className={cn("gap-2", className)}
      disabled={connect.isPending}
      onClick={() => connect.mutate()}
    >
      {connect.isPending ? <Loader2 className="size-4 animate-spin" /> : <GoogleMark />}
      {label}
    </Button>
  );
}

/**
 * Shows the notices a GA-backed payload carries: a reconnect prompt when
 * Google access is missing, and plain-language explanations otherwise.
 */
export function DataNotices({ notices, className }: { notices: DataNotice[]; className?: string }) {
  if (notices.length === 0) return null;
  return (
    <div className={cn("space-y-2", className)}>
      {notices.map((n) => (
        <div
          key={n.message}
          className={cn(
            "flex items-start gap-2.5 rounded-xl border p-3 text-xs",
            n.kind === "error"
              ? "border-negative/30 bg-negative-soft text-foreground"
              : "border-hairline bg-muted text-muted-foreground",
          )}
        >
          {n.kind === "error" ? (
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-negative" />
          ) : n.kind === "connect" ? (
            <GoogleMark className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <Info className="mt-0.5 size-3.5 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="leading-snug">{n.message}</p>
            {n.kind === "connect" ? (
              <ConnectGoogleButton className="mt-2 h-9" size="sm" label="Connect Google" />
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Lists the connected account's GA4 properties. Picking some creates one
 * site per property, named and configured from Google Analytics.
 */
export function GaPropertyPicker({ onDone }: { onDone?: (siteIds: string[]) => void }) {
  const scope = useScope();
  const queryClient = useQueryClient();
  const fetchProperties = useServerFn(listGaProperties);
  const add = useServerFn(addGaSites);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  const properties = useQuery({
    queryKey: ["ga-properties"],
    queryFn: () => fetchProperties({ data: undefined }),
    staleTime: 60_000,
    retry: false,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = properties.data ?? [];
    if (!q) return list;
    return list.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.accountName.toLowerCase().includes(q) ||
        p.propertyId.includes(q),
    );
  }, [properties.data, query]);

  const save = useMutation({
    mutationFn: () => add({ data: { propertyIds: selected } }),
    onSuccess: async ({ siteIds }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["workspace"] }),
        queryClient.invalidateQueries({ queryKey: ["ga-properties"] }),
      ]);
      if (siteIds[0]) scope.setSiteId(siteIds[0]);
      setSelected([]);
      toast.success(
        siteIds.length === 1
          ? "Website added from Google Analytics"
          : `${siteIds.length} websites added`,
      );
      onDone?.(siteIds);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (properties.isPending) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading your Google Analytics properties…
      </div>
    );
  }

  if (properties.error) {
    return (
      <DataNotices
        notices={[
          /access|connect|revoked|expired/i.test(properties.error.message)
            ? { kind: "connect", message: properties.error.message }
            : { kind: "error", message: properties.error.message },
        ]}
      />
    );
  }

  const list = properties.data ?? [];
  if (list.length === 0) {
    return (
      <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
        This Google account can't see any GA4 properties. Ask the property's owner to add it with at
        least Viewer access, or connect a different account.
      </p>
    );
  }

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="space-y-3">
      {list.length > 6 ? (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search properties"
            className="h-11 pl-9"
          />
        </div>
      ) : null}

      <div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
        {filtered.map((p) => {
          const linked = Boolean(p.linkedSiteId);
          const on = selected.includes(p.propertyId);
          return (
            <button
              key={p.propertyId}
              type="button"
              disabled={linked}
              onClick={() => toggle(p.propertyId)}
              aria-pressed={on}
              className={cn(
                "flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors",
                on ? "bg-muted" : "hover:bg-muted/60",
                linked && "cursor-default opacity-60",
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-md border",
                  on || linked
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-hairline",
                )}
              >
                {on || linked ? <Check className="size-3.5" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{p.displayName}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {p.accountName ? `${p.accountName} · ` : ""}
                  {p.propertyId}
                  {linked ? " · already added" : ""}
                </span>
              </span>
            </button>
          );
        })}
        {filtered.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">No property matches “{query}”.</p>
        ) : null}
      </div>

      <Button
        className="h-12 w-full text-base"
        disabled={selected.length === 0 || save.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending
          ? "Adding…"
          : selected.length === 0
            ? "Choose properties to add"
            : `Add ${selected.length} website${selected.length === 1 ? "" : "s"}`}
      </Button>
    </div>
  );
}

/** Connect / disconnect card, used in Settings and the add-website sheet. */
export function GoogleConnectionCard({
  status,
  returnTo,
}: {
  status: GoogleStatus | undefined;
  returnTo?: string;
}) {
  const queryClient = useQueryClient();
  const disconnect = useServerFn(disconnectGoogle);
  const remove = useMutation({
    mutationFn: () => disconnect({ data: undefined }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY });
      await queryClient.invalidateQueries();
      toast.success("Google Analytics disconnected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-muted">
          <GoogleMark className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Google Analytics</p>
          <p className="truncate text-xs text-muted-foreground">
            {!status
              ? "Checking…"
              : status.state === "connected"
                ? `Connected${status.email ? ` as ${status.email}` : ""} · read-only`
                : status.state === "disconnected"
                  ? "Not connected"
                  : "Not available yet"}
          </p>
        </div>
      </div>

      {status?.state === "unavailable" ? (
        <p className="mt-3 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
          {status.reason}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {status?.state === "connected" ? (
          <>
            <ConnectGoogleButton
              className="h-10"
              label="Switch account"
              {...(returnTo ? { returnTo } : {})}
            />
            <Button
              variant="ghost"
              className="h-10 text-muted-foreground"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Disconnect
            </Button>
          </>
        ) : status?.state === "disconnected" ? (
          <ConnectGoogleButton className="h-10" {...(returnTo ? { returnTo } : {})} />
        ) : null}
      </div>
    </div>
  );
}

/**
 * Links an existing site to a GA4 property (or unlinks it). Used for sites
 * created before the switch to Google Analytics.
 */
export function SiteGaLink({
  siteId,
  propertyId,
  propertyName,
  readOnly = false,
}: {
  siteId: string;
  propertyId: string | null;
  propertyName: string | null;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const status = useGoogleStatus();
  const fetchProperties = useServerFn(listGaProperties);
  const link = useServerFn(linkSiteToProperty);
  const [picking, setPicking] = useState(false);

  const properties = useQuery({
    queryKey: ["ga-properties"],
    queryFn: () => fetchProperties({ data: undefined }),
    enabled: picking && status.data?.state === "connected",
    staleTime: 60_000,
    retry: false,
  });

  const save = useMutation({
    mutationFn: (next: string | null) => link({ data: { siteId, propertyId: next } }),
    onSuccess: async () => {
      setPicking(false);
      await queryClient.invalidateQueries();
      toast.success("Data source updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="rounded-xl border border-hairline p-3 text-xs">
      <div className="flex items-center gap-2">
        <GoogleMark className="size-3.5" />
        <p className="font-semibold">Google Analytics property</p>
      </div>
      <p className="mt-1 text-muted-foreground">
        {propertyId
          ? `${propertyName ?? "Property"} · ${propertyId}`
          : "Not linked: this site still reads from the first-party tracker."}
      </p>

      {readOnly ? null : status.data?.state !== "connected" ? (
        status.data?.state === "disconnected" ? (
          <ConnectGoogleButton className="mt-2 h-9" size="sm" label="Connect Google to link" />
        ) : null
      ) : picking ? (
        <div className="mt-2 space-y-1.5">
          {properties.isPending ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Loading properties…
            </p>
          ) : (
            (properties.data ?? []).map((p) => (
              <button
                key={p.propertyId}
                type="button"
                disabled={save.isPending || (Boolean(p.linkedSiteId) && p.linkedSiteId !== siteId)}
                onClick={() => save.mutate(p.propertyId)}
                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-hairline px-2.5 text-left disabled:opacity-50"
              >
                <span className="truncate">{p.displayName}</span>
                <span className="shrink-0 text-muted-foreground">
                  {p.linkedSiteId === siteId ? "current" : p.linkedSiteId ? "in use" : p.propertyId}
                </span>
              </button>
            ))
          )}
          <Button variant="ghost" size="sm" className="h-9" onClick={() => setPicking(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => setPicking(true)}
          >
            <Link2 className="size-3.5" />
            {propertyId ? "Change property" : "Link a property"}
          </Button>
          {propertyId ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-muted-foreground"
              disabled={save.isPending}
              onClick={() => save.mutate(null)}
            >
              Unlink
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** After Google redirects back, say what happened and clean the URL. */
export function useGoogleReturnToast() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google");
    if (!result) return;
    if (result === "connected") {
      toast.success("Google Analytics connected. Choose the properties to add.");
      void queryClient.invalidateQueries();
    } else {
      const reason = url.searchParams.get("reason");
      toast.error(
        reason === "access_denied"
          ? "Google access wasn't granted."
          : reason === "scope"
            ? "Google Analytics access wasn't granted. Tick the Analytics permission and try again."
            : reason === "not_configured"
              ? "Google sign-in isn't configured on this server yet."
              : "Couldn't connect Google Analytics. Please try again.",
      );
    }
    url.searchParams.delete("google");
    url.searchParams.delete("reason");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [queryClient]);
}
