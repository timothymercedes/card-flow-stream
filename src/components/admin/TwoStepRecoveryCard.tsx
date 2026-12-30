import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ownerResetMemberTwoStep } from "@/lib/twoStep.functions";

const REASON_MIN = 10;
/** Owner only: remove a member's lost authenticator after confirming who they are. The server refuses anyone else. */
export function TwoStepRecoveryCard() {
  const reset = useServerFn(ownerResetMemberTwoStep);
  const [username, setUsername] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const short = reason.trim().length < REASON_MIN;
  const submit = async () => {
    setBusy(true);
    try {
      const r = await reset({ data: { username, reason } });
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Two-step verification reset for @${r.username}. They were told in the app and by email.`);
      setUsername(""); setReason("");
    } catch { toast.error("The reset did not go through. Nothing was changed."); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 text-xs">
      <p className="text-muted-foreground">For a member who lost their authenticator app. Confirm who they are first (the account email, recent orders, or the bank's last four digits they can already see). This removes the authenticator only: it does not sign anyone in, and a new authenticator counts for bank changes only after the member signs in again. Only the Owner can do this, and every reset is recorded.</p>
      <label className="block font-semibold">Member username<Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@username" autoComplete="off" className="mt-1 h-9" /></label>
      <label className="block font-semibold">How you confirmed their identity<Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="At least 10 characters" className="mt-1 h-9" aria-describedby="two-step-reset-hint" /></label>
      <p id="two-step-reset-hint" className="text-[11px] text-muted-foreground">{!username.trim() ? "Enter the member's username." : short ? `Write at least ${REASON_MIN} characters (${reason.trim().length} so far).` : "Ready. The member is notified as soon as you reset."}</p>
      <Button size="sm" variant="destructive" disabled={busy || short || !username.trim()} onClick={submit}>{busy ? "Resetting…" : "Reset two-step verification"}</Button>
    </div>
  );
}
