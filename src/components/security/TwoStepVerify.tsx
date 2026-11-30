import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShieldCheck } from "lucide-react";

type Step = { kind: "loading" } | { kind: "done" } | { kind: "enroll"; factorId: string; qr: string; secret: string } | { kind: "verify"; factorId: string } | { kind: "error"; message: string };

/** Set up or confirm an authenticator-app code; calls onVerified once the session reaches two-step level. */
export function TwoStepVerify({ onVerified, reason }: { onVerified: () => void; reason: string }) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2") { if (alive) { setStep({ kind: "done" }); onVerified(); } return; }
      const { data: f } = await supabase.auth.mfa.listFactors();
      const verified = f?.totp?.find((x) => x.status === "verified");
      if (verified) { if (alive) setStep({ kind: "verify", factorId: verified.id }); return; }
      for (const stale of f?.all?.filter((x) => x.status !== "verified") ?? []) await supabase.auth.mfa.unenroll({ factorId: stale.id });
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `PullBid ${Date.now()}` });
      if (!alive) return;
      if (error || !data) setStep({ kind: "error", message: "Two-step setup couldn't start. Please refresh and try again." });
      else setStep({ kind: "enroll", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (step.kind !== "enroll" && step.kind !== "verify") return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.trim() });
    setBusy(false);
    if (error) { setErr("That code didn't work. Check your authenticator app and try again."); return; }
    setStep({ kind: "done" }); onVerified();
  };

  if (step.kind === "loading" || step.kind === "done") return <p className="text-sm text-muted-foreground">Checking two-step sign-in…</p>;
  if (step.kind === "error") return <p className="text-sm text-destructive">{step.message}</p>;
  return (
    <div className="mx-auto max-w-sm space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">Two-step sign-in</h2></div>
      <p className="text-sm text-muted-foreground">{reason}</p>
      {step.kind === "enroll" && (
        <div className="space-y-2">
          <p className="text-sm">Scan this with an authenticator app (Google Authenticator, Authy, 1Password), then enter the 6-digit code.</p>
          <img src={step.qr} alt="Authenticator setup QR code" className="mx-auto h-44 w-44 rounded bg-white p-2" />
          <p className="break-all text-center text-xs text-muted-foreground">Or enter key: {step.secret}</p>
        </div>
      )}
      <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Authentication code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      {err && <p className="text-sm text-destructive">{err}</p>}
      <Button className="w-full" disabled={busy || code.length !== 6} onClick={submit}>{busy ? "Checking…" : "Verify"}</Button>
    </div>
  );
}
