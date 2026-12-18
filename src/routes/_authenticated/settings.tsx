import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AccessCard } from "@/components/access-card";
import { AppShell } from "@/components/app-shell";
import { SharedLinks } from "@/components/share-sheet";
import { Card, SectionTitle } from "@/components/data-bits";
import { GoogleConnectionCard, SiteGaLink, useGoogleStatus } from "@/components/google-connect";
import { TrackerHealthCard } from "@/components/tracker-health";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openAddWebsite } from "@/lib/add-website";
import { brand, pageTitle } from "@/lib/brand";
import { DEFAULT_TAG_COLOR } from "@/lib/palette";
import { useScope } from "@/lib/scope";
import { rotateSecret, updateSite, upsertTag } from "@/lib/workspace.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: pageTitle("Settings") },
      { name: "description", content: "Manage your Google Analytics connection, sites and tags." },
      { property: "og:title", content: pageTitle("Settings") },
      { property: "og:description", content: "Connect Google Analytics and manage your sites." },
    ],
  }),
  component: SettingsPage,
});

function copy(text: string) {
  void navigator.clipboard.writeText(text);
  toast.success("Copied");
}

function SettingsPage() {
  const scope = useScope();
  const queryClient = useQueryClient();
  const rotate = useServerFn(rotateSecret);
  const update = useServerFn(updateSite);
  const tagUpsert = useServerFn(upsertTag);
  const google = useGoogleStatus();

  const [created, setCreated] = useState<{ publicKey: string; secret: string } | null>(null);
  const [tagName, setTagName] = useState("");

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const rotateKey = useMutation({
    mutationFn: (siteId: string) => rotate({ data: { siteId } }),
    onSuccess: (result) => {
      setCreated((prev) => ({ publicKey: prev?.publicKey ?? "", secret: result.secret }));
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
      toast.success("New server secret generated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addTag = useMutation({
    mutationFn: () => tagUpsert({ data: { name: tagName, color: DEFAULT_TAG_COLOR } }),
    onSuccess: () => {
      setTagName("");
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const renameSite = useMutation({
    mutationFn: (site: (typeof scope.workspace.sites)[number]) =>
      update({
        data: {
          siteId: site.id,
          name: site.name,
          domain: site.domain ?? "",
          currency: site.currency,
          timezone: site.timezone,
          allowedHosts: site.allowedHosts,
          tagIds: site.tagIds,
        },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["workspace"] }),
  });

  return (
    <AppShell title="Settings" subtitle="Google Analytics, sites and tags" showScope={false}>
      {scope.workspace.isDemo ? (
        <Card className="mb-4 bg-muted">
          <p className="text-sm font-medium">You're viewing demo data</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Connect Google Analytics and add a property — your own sites replace the demo workspace
            straight away.
          </p>
        </Card>
      ) : null}

      <AccessCard />

      <SharedLinks />

      <SectionTitle>Data source</SectionTitle>
      <GoogleConnectionCard status={google.data} />
      <Button className="mt-3 h-11 w-full gap-2" onClick={() => openAddWebsite()}>
        <Plus className="size-4" /> Add websites from Google Analytics
      </Button>

      {created ? (
        <Card className="mt-3 space-y-2 border-positive">
          <p className="text-sm font-semibold">Save your server secret now</p>
          <p className="text-xs text-muted-foreground">
            It is shown once and never again. Use it only server-side, in the
            <code className="mx-1 rounded bg-muted px-1">x-revenue-secret</code> header.
          </p>
          <button
            className="w-full break-all rounded-xl bg-muted p-3 text-left font-mono text-xs"
            onClick={() => copy(created.secret)}
          >
            {created.secret}
          </button>
        </Card>
      ) : null}

      <SectionTitle>Your sites</SectionTitle>
      <div className="space-y-3">
        {scope.workspace.sites.map((site) => (
          <Card key={site.id} className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{site.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {site.domain ?? "no domain"} · {site.currency} ·{" "}
                  {site.gaPropertyId
                    ? `Google Analytics · ${site.timezone}`
                    : site.lastEventAt
                      ? `tracker · last event ${new Date(site.lastEventAt).toLocaleString()}`
                      : "tracker · no events yet"}
                </p>
              </div>
            </div>

            <SiteGaLink
              siteId={site.id}
              propertyId={site.gaPropertyId}
              propertyName={site.gaPropertyName}
              readOnly={scope.workspace.isDemo}
            />

            {site.publicKey && !site.gaPropertyId ? (
              <>
                <div>
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Install snippet
                  </p>
                  <button
                    className="flex w-full items-start gap-2 rounded-xl bg-muted p-3 text-left font-mono text-[11px] leading-relaxed"
                    onClick={() =>
                      copy(
                        `<script defer src="${origin}${brand.trackerFile}" data-key="${site.publicKey}"></script>`,
                      )
                    }
                  >
                    <Copy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <span className="break-all">{`<script defer src="${origin}${brand.trackerFile}" data-key="${site.publicKey}"></script>`}</span>
                  </button>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Paste it in the <code>&lt;head&gt;</code> of every page. Using a hash router (
                    <code>/#/pricing</code>)? Add <code>data-hash="true"</code> so each screen is
                    counted as its own page.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-muted-foreground">
                    Server secret: {site.secretHint ?? "not set"}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={rotateKey.isPending || scope.workspace.isDemo}
                    onClick={() => rotateKey.mutate(site.id)}
                  >
                    Rotate
                  </Button>
                </div>
              </>
            ) : null}

            {site.gaPropertyId ? null : (
              <TrackerHealthCard siteId={site.id} readOnly={scope.workspace.isDemo} />
            )}

            <div className="flex flex-wrap gap-1.5">
              {scope.workspace.tags.map((tag) => {
                const on = site.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    disabled={scope.workspace.isDemo}
                    onClick={() =>
                      renameSite.mutate({
                        ...site,
                        tagIds: on
                          ? site.tagIds.filter((id) => id !== tag.id)
                          : [...site.tagIds, tag.id],
                      })
                    }
                    className="rounded-full border px-2.5 py-1 text-[11px] font-medium"
                    style={
                      on ? { borderColor: tag.color, backgroundColor: `${tag.color}1a` } : undefined
                    }
                  >
                    {tag.name}
                  </button>
                );
              })}
            </div>
          </Card>
        ))}
      </div>

      <SectionTitle>Tags</SectionTitle>
      <Card className="flex gap-2">
        <Input
          value={tagName}
          onChange={(e) => setTagName(e.target.value)}
          placeholder="e.g. client work"
          className="h-11"
        />
        <Button
          className="h-11"
          disabled={!tagName.trim() || addTag.isPending}
          onClick={() => addTag.mutate()}
        >
          Add
        </Button>
      </Card>

      {scope.workspace.sites.some((site) => site.publicKey && !site.gaPropertyId) ? (
        <>
          <SectionTitle hint="tracker sites only">Server-side revenue</SectionTitle>
          <Card>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Post purchases from your backend so revenue can never be faked from a browser:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-muted p-3 font-mono text-[10px] leading-relaxed">{`POST ${origin}/api/public/revenue
x-revenue-secret: <your server secret>

{
  "key": "<public key>",
  "orderId": "1234",
  "amountMinor": 4900,
  "currency": "USD",
  "externalCustomerId": "user_9",
  "anonId": "<rv anon id>"
}`}</pre>
          </Card>
        </>
      ) : null}
    </AppShell>
  );
}
