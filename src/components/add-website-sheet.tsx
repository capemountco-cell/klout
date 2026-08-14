import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { closeAddWebsite, useAddWebsiteOpen } from "@/lib/add-website";
import { useScope } from "@/lib/scope";
import { createSite } from "@/lib/workspace.functions";

/**
 * The only Add Website form in the app. Rendered at the app root and portalled
 * to <body>, so it is never nested inside another overlay. Sized with 100dvh
 * plus a visualViewport fallback so iOS Safari keyboards can't hide the fields.
 */
export function AddWebsiteSheet() {
  const open = useAddWebsiteOpen();
  const scope = useScope();
  const queryClient = useQueryClient();
  const create = useServerFn(createSite);

  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  // Lock background scrolling only while the sheet is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Keep the sheet exactly as tall as the visible viewport when the keyboard
  // opens or closes on older iOS Safari versions.
  useEffect(() => {
    if (!open || typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const sync = () => setHeight(vv.height);
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      setHeight(null);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAddWebsite();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const addSite = useMutation({
    mutationFn: () =>
      create({
        data: { name: name.trim(), domain: domain.trim(), currency: "USD", timezone: "UTC" },
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      if (result.siteId) scope.setSiteId(result.siteId);
      setName("");
      setDomain("");
      setError(null);
      closeAddWebsite();
      toast.success("Website added and selected");
    },
    // Typed values are preserved; the real error is shown next to the form.
    onError: (e: Error) => setError(e.message),
  });

  if (!open || typeof document === "undefined") return null;

  const nameInvalid = name.trim().length === 0;
  const disabled = nameInvalid || addSite.isPending;

  function submit() {
    if (disabled) return;
    setError(null);
    addSite.mutate();
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add website"
      className="fixed inset-0 z-[100] flex flex-col bg-background"
      style={height ? { height: `${height}px` } : { height: "100dvh" }}
    >
      <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-hairline bg-background px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3">
        <h2 className="text-base font-semibold tracking-tight">Add website</h2>
        <button
          type="button"
          onClick={() => closeAddWebsite()}
          aria-label="Close"
          className="-mr-2 flex size-11 items-center justify-center text-foreground"
        >
          <X className="size-6" strokeWidth={1.5} />
        </button>
      </header>

      <form
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [-webkit-overflow-scrolling:touch]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="add-site-name">Name</Label>
          <Input
            id="add-site-name"
            className="h-12 text-base"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center" })}
            placeholder="Acme Store"
            autoComplete="off"
            aria-invalid={nameInvalid}
          />
          {nameInvalid ? (
            <p className="text-xs text-muted-foreground">A name is required.</p>
          ) : null}
        </div>

        <div className="mt-4 space-y-1.5">
          <Label htmlFor="add-site-domain">Domain (optional)</Label>
          <Input
            id="add-site-domain"
            className="h-12 text-base"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center" })}
            placeholder="acme.com"
            inputMode="url"
            autoComplete="off"
          />
        </div>

        {error ? <p className="mt-4 text-xs text-destructive">{error}</p> : null}

        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>

      <div className="shrink-0 border-t border-hairline bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
        <Button className="h-12 w-full text-base" disabled={disabled} onClick={submit}>
          {addSite.isPending ? "Adding…" : "Save website"}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
