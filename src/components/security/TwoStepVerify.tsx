import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getStaffCodeStatus } from "@/lib/staffCode.functions";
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

/**
 * The staff portal's two-step entry. While personal access codes are not switched on, staff confirm an
 * authenticator app as before. Once they are, the portal asks for the personal code instead, and an
 * authenticator code is asked only from accounts that have two-step sign-in switched on themselves.
 */
export function StaffPortalTwoStep({ onVerified }: { onVerified: () => void }) {
  const readStatus = useServerFn(getStaffCodeStatus);
  const [need, setNeed] = useState<"checking" | "authenticator" | "account">("checking");
  useEffect(() => {
    let alive = true;
    (async () => {
      let installed = false;
      try { installed = (await readStatus()).installed; } catch { installed = false; }
      if (!installed) { if (alive) setNeed("authenticator"); return; }
      const [{ data: aal }, { data: f, error }] = await Promise.all([supabase.auth.mfa.getAuthenticatorAssuranceLevel(), supabase.auth.mfa.listFactors()]);
      if (!alive) return;
      // If the account's own two-step setting cannot be read, ask rather than skip.
      const hasFactor = !!error || !!f?.totp?.some((x) => x.status === "verified");
      if (hasFactor && aal?.currentLevel !== "aal2") setNeed("account"); else onVerified();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (need === "checking") return <p role="status" className="text-sm text-muted-foreground">Checking staff access…</p>;
  return <TwoStepVerify onVerified={onVerified} reason={need === "account"
    ? "Two-step sign-in is switched on for your account, so confirm your authenticator app first. Your personal access code comes next."
    : "Staff accounts must confirm a code from an authenticator app before opening the portal."} />;
}
