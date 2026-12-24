import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/lib/supabase/client";
import { brand, pageTitle } from "@/lib/brand";
import {
  PIN_LENGTH,
  handleToEmail,
  isValidHandle,
  isValidPin,
  normalizeHandle,
} from "@/lib/device-session";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: pageTitle("Restore access") },
      {
        name: "description",
        content: `Restore an existing ${brand.name} workspace on this device with your handle and PIN.`,
      },
      { property: "og:title", content: pageTitle("Restore access") },
      {
        name: "og:description",
        content: "No email, no password reset — just a handle and a 6-digit PIN.",
      },
    ],
  }),
  component: RestorePage,
});

/**
 * Accounts copied from the old database have no PIN here until their first
 * sign-in; the klout-restore Edge Function verifies it against the old one.
 */
async function restoreCopiedAccount(handle: string, pin: string): Promise<boolean> {
  const { error } = await supabase.functions.invoke("klout-restore", {
    body: { handle: normalizeHandle(handle), pin },
  });
  return !error;
}

function RestorePage() {
  const navigate = useNavigate();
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
      const credentials = { email: handleToEmail(handle), password: pin };
      let { error } = await supabase.auth.signInWithPassword(credentials);
      if (error && (await restoreCopiedAccount(handle, pin))) {
        ({ error } = await supabase.auth.signInWithPassword(credentials));
      }
      if (error) throw new Error("That handle and PIN don't match a workspace");
      navigate({ to: "/dashboard", replace: true });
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
          <h1 className="text-2xl font-semibold tracking-tight">Restore your workspace</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Only needed if you already saved a handle and PIN on another device. Otherwise just
            start using {brand.name} — no account required.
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
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              className="h-11 tracking-[0.4em]"
            />
          </div>
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy ? "Working…" : "Restore workspace"}
          </Button>
        </form>

        <button
          className="mt-5 w-full text-center text-sm text-muted-foreground"
          onClick={() => navigate({ to: "/dashboard" })}
        >
          Skip — continue on this device
        </button>
      </div>
    </div>
  );
}
