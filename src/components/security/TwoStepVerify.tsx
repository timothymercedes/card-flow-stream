import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getStaffCodeStatus } from "@/lib/staffCode.functions";
import { noteAuthenticatorAdded } from "@/lib/twoStep.functions";
import { claimsOfToken, signedInRecently } from "@/lib/twoStepFresh";
import { staffPortalEntry } from "@/lib/staffCode";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShieldCheck } from "lucide-react";

type Step = { kind: "loading" } | { kind: "done" } | { kind: "enroll"; factorId: string; qr: string; secret: string } | { kind: "verify"; factorId: string } | { kind: "error"; message: string } | { kind: "signin" };

/** Set up or confirm an authenticator-app code; calls onVerified once the session reaches two-step level. */
export function TwoStepVerify({ onVerified, reason, askAgain = false, sensitive = false }: { onVerified: () => void; reason: string; /** Ask for a new code even when this sign-in already passed two-step earlier. */ askAgain?: boolean; /** Guards money settings: a first authenticator may only be set up right after signing in. The server checks again. */ sensitive?: boolean }) {
  const noteAdded = useServerFn(noteAuthenticatorAdded);
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2" && !askAgain) { if (alive) { setStep({ kind: "done" }); onVerified(); } return; }
      const { data: f } = await supabase.auth.mfa.listFactors();
      const verified = f?.totp?.find((x) => x.status === "verified");
      if (verified) { if (alive) setStep({ kind: "verify", factorId: verified.id }); return; }
      if (sensitive) {
        const { data: session } = await supabase.auth.getSession();
        if (!signedInRecently(claimsOfToken(session.session?.access_token))) { if (alive) setStep({ kind: "signin" }); return; }
      }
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
    if (step.kind === "enroll") void noteAdded().catch(() => null); // tells the account owner; never blocks
    setStep({ kind: "done" }); onVerified();
  };

  if (step.kind === "loading" || step.kind === "done") return <p className="text-sm text-muted-foreground">Checking two-step sign-in…</p>;
  if (step.kind === "error") return <p className="text-sm text-destructive">{step.message}</p>;
  if (step.kind === "signin") return (
    <div role="status" className="mx-auto max-w-sm space-y-3 rounded-xl border bg-card p-5">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">Sign in again first</h2></div>
      <p className="text-sm text-muted-foreground">To set up two-step verification for bank and payout settings, we need to know it is really you. Sign out, sign in again with your password or provider, then come straight back here. Everything else in your account keeps working without this step.</p>
      <Button className="w-full" onClick={async () => { await supabase.auth.signOut(); window.location.assign("/auth"); }}>Sign out and sign in again</Button>
    </div>
  );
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
      {step.kind === "verify" && <p className="text-xs text-muted-foreground">Lost your authenticator? <a href="/support" className="underline">Contact support</a>. After we confirm your identity, the Owner can reset it; you are told by email, and nobody can change your bank details in the meantime.</p>}
      <Button className="w-full" disabled={busy || code.length !== 6} onClick={submit}>{busy ? "Checking…" : "Verify"}</Button>
    </div>
  );
}

/**
 * The staff portal's two-step entry. While personal access codes are not switched on, staff confirm an
 * authenticator app as before. Once installed, entry goes directly to StaffCodeGate regardless of
 * account MFA. Account MFA and the Owner's authenticator recovery remain independent and unchanged.
 */
export function StaffPortalTwoStep({ onVerified }: { onVerified: () => void }) {
  const readStatus = useServerFn(getStaffCodeStatus);
  const [need, setNeed] = useState<"checking" | "authenticator" | "unavailable">("checking");
  useEffect(() => {
    let alive = true;
    (async () => {
      let entry: ReturnType<typeof staffPortalEntry> = "unavailable";
      try { entry = staffPortalEntry(await readStatus()); } catch { entry = "unavailable"; }
      if (!alive) return;
      if (entry === "personal") onVerified(); else setNeed(entry);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (need === "checking") return <p role="status" className="text-sm text-muted-foreground">Checking staff access…</p>;
  if (need === "unavailable") return <p role="alert" className="text-sm text-destructive">Staff access could not be checked. Refresh to try again; the portal stays closed.</p>;
  return <TwoStepVerify onVerified={onVerified} reason="Staff accounts must confirm a code from an authenticator app before opening the portal." />;
}
