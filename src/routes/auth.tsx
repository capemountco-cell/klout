import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/lib/supabase/client";
import { brand, pageTitle } from "@/lib/brand";
import { PIN_LENGTH, handleToEmail, isValidHandle, isValidPin } from "@/lib/device-session";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: pageTitle("Open your workspace") },
      {
        name: "description",
        content: `Open your ${brand.name} workspace with a handle and PIN.`,
      },
      { property: "og:title", content: pageTitle("Open your workspace") },
      {
        name: "og:description",
        content: "No email, no password reset — just a handle and a 6-digit PIN.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    next:
      typeof search["next"] === "string" && search["next"].startsWith("/")
        ? search["next"]
        : undefined,
  }),
  component: AccessPage,
});

/** Handle + PIN accounts are created by the klout-account Edge Function in Supabase. */
async function createAccount(handle: string, pin: string) {
  const { error } = await supabase.functions.invoke("klout-account", { body: { handle, pin } });
  if (!error) return;
  let message = "Could not create the workspace";
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === "function") {
    const body = (await context.json().catch(() => null)) as { error?: string } | null;
    if (body?.error) message = body.error;
  }
  throw new Error(message);
}

function AccessPage() {
  const navigate = useNavigate();
  const { next } = Route.useSearch();
  const [mode, setMode] = useState<"create" | "signin">("create");
  const [handle, setHandle] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidHandle(handle)) {
      toast.error("Handle must be at least 3 characters");
      return;
    }
    if (!isValidPin(pin)) {
      toast.error(`PIN must be ${PIN_LENGTH} digits`);
      return;
    }
    setBusy(true);
    try {
      await supabase.auth.signOut();
      if (mode === "create") await createAccount(handle, pin);
      const { error } = await supabase.auth.signInWithPassword({
        email: handleToEmail(handle),
        password: pin,
      });
      if (error) throw new Error("That handle and PIN don't match a workspace");
      if (next) window.location.assign(next);
      else navigate({ to: "/dashboard", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-background px-5 py-10">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-8">
          <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-primary text-lg font-semibold text-primary-foreground">
            {brand.mark}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === "create" ? "Create your workspace" : "Open your workspace"}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {mode === "create"
              ? `Pick a handle and a ${PIN_LENGTH}-digit PIN. Use them to open ${brand.name} on any device. No email, ever.`
              : "Enter the handle and PIN you chose when you created the workspace."}
          </p>
        </div>

        <form className="space-y-3" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="handle">Handle</Label>
            <Input
              id="handle"
              required
              autoCapitalize="none"
              autoComplete="username"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className="h-11"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pin">{PIN_LENGTH}-digit PIN</Label>
            <Input
              id="pin"
              type="password"
              required
              inputMode="numeric"
              maxLength={PIN_LENGTH}
              autoComplete={mode === "create" ? "new-password" : "current-password"}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              className="h-11 tracking-[0.4em]"
            />
          </div>
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy ? "Working…" : mode === "create" ? "Create workspace" : "Open workspace"}
          </Button>
        </form>

        <button
          className="mt-5 w-full text-center text-sm text-muted-foreground"
          onClick={() => setMode(mode === "create" ? "signin" : "create")}
        >
          {mode === "create" ? "Already have a handle? Sign in" : "New here? Create a workspace"}
        </button>
      </div>
    </div>
  );
}
