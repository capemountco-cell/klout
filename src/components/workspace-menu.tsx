import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { openAddWebsite } from "@/lib/add-website";
import { useScope } from "@/lib/scope";

/**
 * Full-viewport navigation overlay opened from the avatar button.
 * Routes, permissions and the site-creation flow are unchanged — this is
 * presentation only.
 */
export function WorkspaceMenu({ mark }: { mark: string }) {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  /** Set when a row navigates, so the history cleanup does not undo the route. */
  const navigatedRef = useRef(false);

  const close = useCallback(() => setOpen(false), []);

  // Lock background scroll and restore focus to the avatar on close.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }, 0);
    return () => {
      document.body.style.overflow = previous;
      window.clearTimeout(focusTimer);
      triggerRef.current?.focus();
    };
  }, [open]);

  // Escape closes; Tab is trapped inside the overlay.
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  // Browser Back dismisses the overlay instead of leaving the screen.
  useEffect(() => {
    if (!open) return;
    window.history.pushState({ workspaceMenu: true }, "");
    const onPop = () => setOpen(false);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (!navigatedRef.current && window.history.state?.workspaceMenu) window.history.back();
      navigatedRef.current = false;
    };
  }, [open]);

  function go(action: () => void) {
    navigatedRef.current = true;
    close();
    // Reuse the overlay's own history entry for the destination so Back
    // returns to the previous screen instead of reopening the menu.
    if (window.history.state?.workspaceMenu) window.history.replaceState({}, "");
    action();
  }

  async function login() {
    await queryClient.cancelQueries();
    queryClient.clear();
    navigate({ to: "/auth", search: { next: undefined } });
  }

  const rows: { label: string; run: () => void }[] = [
    {
      label: "Manage sites",
      run: () => navigate({ to: "/stats", search: { scope: "portfolio" } }),
    },
    { label: "Insights", run: () => navigate({ to: "/insights" }) },
    { label: "Settings", run: () => navigate({ to: "/settings" }) },
    { label: "Login", run: () => void login() },
  ];

  return (
    <>
      <Button
        ref={triggerRef}
        variant="outline"
        size="icon"
        className="size-11 shrink-0 rounded-full"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open workspace menu"
        onClick={() => setOpen(true)}
      >
        <span className="text-sm font-semibold">{mark}</span>
      </Button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            >
              <div className="mx-auto flex h-full w-full max-w-2xl flex-col px-6">
                <div className="flex items-start justify-between pt-6">
                  <p id={titleId} className="text-lg font-medium tracking-tight">
                    {scope.workspace.realWorkspaceName ?? scope.workspace.workspaceName}
                  </p>
                  <button
                    data-autofocus
                    onClick={close}
                    aria-label="Close menu"
                    className="-mr-2 -mt-2 flex size-12 items-center justify-center text-foreground"
                  >
                    <X className="size-7" strokeWidth={1.5} />
                  </button>
                </div>

                <nav className="mt-10 flex-1 overflow-y-auto">
                  {rows.map((row) => (
                    <button
                      key={row.label}
                      onClick={() => go(row.run)}
                      className="flex w-full items-center border-b border-hairline py-6 text-left text-[28px] font-medium leading-none tracking-tight text-foreground"
                    >
                      {row.label}
                    </button>
                  ))}
                </nav>

                <div className="py-8">
                  <button
                    onClick={() => go(() => openAddWebsite())}
                    className="min-h-14 w-full rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground"
                  >
                    + Add a website
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
