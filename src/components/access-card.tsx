import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, SectionTitle } from "@/components/data-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/lib/supabase/client";
import { PIN_LENGTH, handleFromEmail, isValidPin } from "@/lib/device-session";

/** Shows which handle this workspace opens with, and lets the owner change the PIN. */
export function AccessCard() {
  const [handle, setHandle] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setHandle(handleFromEmail(data.user?.email)));
  }, []);

  async function save() {
    if (!isValidPin(pin)) {
      toast.error(`PIN must be exactly ${PIN_LENGTH} digits`);
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pin });
      if (error) throw new Error(error.message);
      setPin("");
      toast.success("PIN updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the PIN");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SectionTitle>Access</SectionTitle>
      <Card className="space-y-3">
        <p className="text-sm font-medium">{handle ? `Signed in as “${handle}”` : "Signed in"}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          On another device, open {"/auth"} and enter this handle with your PIN.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="access-pin">New {PIN_LENGTH}-digit PIN</Label>
          <Input
            id="access-pin"
            type="password"
            inputMode="numeric"
            maxLength={PIN_LENGTH}
            autoComplete="new-password"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            className="h-11 tracking-[0.4em]"
          />
        </div>
        <Button className="h-11 w-full" disabled={busy || !pin} onClick={() => void save()}>
          {busy ? "Saving…" : "Change PIN"}
        </Button>
      </Card>
    </>
  );
}
