import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import {
  GaPropertyPicker,
  GoogleConnectionCard,
  useGoogleStatus,
} from "@/components/google-connect";
import { closeAddWebsite, useAddWebsiteOpen } from "@/lib/add-website";

/**
 * The only Add Website form in the app. Sites are added by picking Google
 * Analytics properties; the first-party tracker is no longer offered.
 * Rendered at the app root and portalled to <body>, so it is never nested
 * inside another overlay. Sized with 100dvh plus a visualViewport fallback so
 * iOS Safari keyboards can't hide the fields.
 */
export function AddWebsiteSheet() {
  const open = useAddWebsiteOpen();
  const status = useGoogleStatus();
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

  if (!open || typeof document === "undefined") return null;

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

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [-webkit-overflow-scrolling:touch]">
        <p className="mb-4 text-sm text-muted-foreground">
          Websites come straight from your Google Analytics properties. Nothing to install: the
          numbers you see here are Google's own.
        </p>

        {status.isPending ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking your Google connection…
          </div>
        ) : status.data?.state === "connected" ? (
          <GaPropertyPicker onDone={() => closeAddWebsite()} />
        ) : (
          <div className="space-y-3">
            <GoogleConnectionCard status={status.data} returnTo="/stats?add=true" />
            {status.data?.state === "disconnected" ? (
              <p className="text-xs text-muted-foreground">
                You'll be sent to Google to approve read-only access to Analytics, then brought back
                here to pick your properties.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
