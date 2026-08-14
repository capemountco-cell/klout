import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ChevronDown, Plus, Search, Settings2, Tag as TagIcon } from "lucide-react";
import { useMemo, useState } from "react";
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
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { createSite, deleteTag, upsertTag } from "@/lib/workspace.functions";

const TAG_COLORS = ["#16a34a", "#2563eb", "#db2777", "#ea580c", "#7c3aed", "#0891b2"];

/**
 * Persistent site context shared by Revenue, Insights and Stats.
 * Tapping the chip opens the full site-selection experience: search, tag
 * filters, Add Website, Manage sites and Manage tags.
 */
export function SiteSelector() {
  const scope = useScope();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium"
        aria-label="Change website"
      >
        <span className="max-w-[9rem] truncate">{scope.activeSite?.name ?? "Select a site"}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      <SiteSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

export function SiteSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useServerFn(createSite);
  const tagUpsert = useServerFn(upsertTag);
  const tagDelete = useServerFn(deleteTag);

  const [query, setQuery] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [tagName, setTagName] = useState("");

  const readOnly = scope.workspace.isDemo;

  const sites = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scope.workspace.sites.filter((site) => {
      const matchesQuery =
        !q || site.name.toLowerCase().includes(q) || (site.domain ?? "").toLowerCase().includes(q);
      const matchesTags =
        activeTags.length === 0 || activeTags.every((id) => site.tagIds.includes(id));
      return matchesQuery && matchesTags;
    });
  }, [scope.workspace.sites, query, activeTags]);

  const addSite = useMutation({
    mutationFn: () => create({ data: { name, domain, currency: "USD", timezone: "UTC" } }),
    onSuccess: async (result) => {
      setName("");
      setDomain("");
      setAddOpen(false);
      onOpenChange(false);
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      if (result.siteId) scope.setSiteId(result.siteId);
      toast.success("Website added");
      navigate({ to: "/stats" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addTag = useMutation({
    mutationFn: () =>
      tagUpsert({
        data: {
          name: tagName,
          color: TAG_COLORS[scope.workspace.tags.length % TAG_COLORS.length]!,
        },
      }),
    onSuccess: () => {
      setTagName("");
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeTag = useMutation({
    mutationFn: (id: string) => tagDelete({ data: { id } }),
    onSuccess: () => {
      setActiveTags([]);
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Websites</DrawerTitle>
            <DrawerDescription>
              Pick the site that Revenue, Insights and Stats should report on.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sites or domains"
                className="h-11 pl-9"
                aria-label="Search sites"
              />
            </div>

            {scope.workspace.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {scope.workspace.tags.map((tag) => {
                  const on = activeTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      onClick={() =>
                        setActiveTags((prev) =>
                          on ? prev.filter((id) => id !== tag.id) : [...prev, tag.id],
                        )
                      }
                      className={cn(
                        "min-h-9 rounded-full border border-hairline px-3 py-1.5 text-xs font-medium",
                        on && "border-transparent",
                      )}
                      style={on ? { backgroundColor: `${tag.color}22`, color: tag.color } : undefined}
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="max-h-[45vh] divide-y divide-hairline overflow-y-auto rounded-xl border border-hairline">
              {sites.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  No sites match. Clear the search or add a website.
                </p>
              ) : (
                sites.map((site) => {
                  const selected = scope.siteId === site.id;
                  return (
                    <button
                      key={site.id}
                      onClick={() => {
                        scope.setSiteId(site.id);
                        onOpenChange(false);
                      }}
                      className="flex min-h-12 w-full items-center gap-3 px-3 py-2.5 text-left"
                    >
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          site.lastEventAt &&
                            Date.now() - new Date(site.lastEventAt).getTime() < 30 * 60_000
                            ? "bg-positive"
                            : "bg-muted-foreground/30",
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{site.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {site.domain ?? "no domain"}
                        </span>
                      </span>
                      {selected ? <Check className="size-4 shrink-0" /> : null}
                    </button>
                  );
                })
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Button className="h-11" onClick={() => setAddOpen(true)} disabled={readOnly}>
                <Plus className="size-4" /> Add
              </Button>
              <Button
                variant="outline"
                className="h-11"
                onClick={() => {
                  onOpenChange(false);
                  navigate({ to: "/stats", search: { scope: "portfolio" } });
                }}
              >
                <Settings2 className="size-4" /> Manage
              </Button>
              <Button variant="outline" className="h-11" onClick={() => setTagOpen(true)}>
                <TagIcon className="size-4" /> Tags
              </Button>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={addOpen} onOpenChange={setAddOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Add Website</DrawerTitle>
            <DrawerDescription>
              We'll select it straight away and open its Stats overview.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="space-y-1.5">
              <Label htmlFor="sel-site-name">Name</Label>
              <Input
                id="sel-site-name"
                className="h-11"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Acme Store"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sel-site-domain">Domain</Label>
              <Input
                id="sel-site-domain"
                className="h-11"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="acme.com"
                inputMode="url"
              />
            </div>
            <Button
              className="h-11 w-full"
              disabled={!name.trim() || addSite.isPending}
              onClick={() => addSite.mutate()}
            >
              Add website
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={tagOpen} onOpenChange={setTagOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Tags</DrawerTitle>
            <DrawerDescription>Group sites by client, brand or stage.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="flex gap-2">
              <Input
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="e.g. client work"
                className="h-11"
              />
              <Button
                className="h-11"
                disabled={!tagName.trim() || addTag.isPending || readOnly}
                onClick={() => addTag.mutate()}
              >
                Add
              </Button>
            </div>
            <div className="divide-y divide-hairline rounded-xl border border-hairline">
              {scope.workspace.tags.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No tags yet.</p>
              ) : (
                scope.workspace.tags.map((tag) => (
                  <div key={tag.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden
                    />
                    <span className="flex-1 truncate text-sm">{tag.name}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      disabled={readOnly || removeTag.isPending}
                      onClick={() => removeTag.mutate(tag.id)}
                      aria-label={`Delete ${tag.name}`}
                    >
                      <TagIcon className="size-4" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
