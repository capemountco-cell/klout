import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, SectionTitle } from "@/components/data-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  PIN_LENGTH,
  handleToEmail,
  isValidHandle,
  isValidPin,
  normalizeHandle,
} from "@/lib/device-session";

/**
 * Optional access backup: no email, no account. This browser already owns the
 * workspace; a handle + PIN simply lets you open it somewhere else too.
 */
export function AccessCard() {
  const [claimedHandle, setClaimedHandle] = useState<string | null>(null);
  const [handle, setHandle] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      const email = data.user?.email;
      if (email?.endsWith("@device.local")) setClaimedHandle(email.replace("@device.local", ""));
    });
  }, []);

  async function save() {
    if (!isValidHandle(handle)) {
      toast.error("Handle must be at least 3 characters (letters, numbers, hyphens)");
      return;
    }
    if (!isValidPin(pin)) {
      toast.error(`PIN must be exactly ${PIN_LENGTH} digits`);
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({
        email: handleToEmail(handle),
        password: pin,
      });
      if (error) {
        throw new Error(
          error.message.toLowerCase().includes("already")
            ? "That handle is taken — try another"
            : error.message,
        );
      }
      await supabase.auth.refreshSession();
      setClaimedHandle(normalizeHandle(handle));
      setHandle("");
      setPin("");
      toast.success("Access saved — you can restore this workspace anywhere");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save access");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionTitle>Access</SectionTitle>
      <Card className="space-y-3">
        {claimedHandle ? (
          <>
            <p className="text-sm font-medium">Saved as “{claimedHandle}”</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              On another device, open the restore screen and enter this handle with your PIN. You
              can update the handle or PIN below at any time.
            </p>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-muted-foreground">
            This workspace lives in this browser — no account needed. Add a handle and a{" "}
            {PIN_LENGTH}-digit PIN if you also want to open it on another device. No email, ever.
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="access-handle">Handle</Label>
          <Input
            id="access-handle"
            value={handle}
            autoCapitalize="none"
            placeholder="acme-team"
            onChange={(e) => setHandle(e.target.value)}
            className="h-11"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="access-pin">{PIN_LENGTH}-digit PIN</Label>
          <Input
            id="access-pin"
            type="password"
            inputMode="numeric"
            maxLength={PIN_LENGTH}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            className="h-11 tracking-[0.4em]"
          />
        </div>
        <Button className="h-11 w-full" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : claimedHandle ? "Update handle & PIN" : "Save access"}
        </Button>
      </Card>
    </>
  );
}
