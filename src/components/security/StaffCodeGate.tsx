import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStaffCodeStatus, recoverStaffCode, requestStaffCodeReset, setStaffCode, verifyStaffCode } from "@/lib/staffCode.functions";
import { lockWait, staffCodeFailureText, staffCodeProblem, staffGateScreen, STAFF_CODE_LENGTH, type StaffCodeResult } from "@/lib/staffCode";

/** Counts down a temporary lockout and reports when it has ended. */
function useLockout(until: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!until) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [until]);
  return until && new Date(until).getTime() > now ? lockWait(until, now) : null;
}

/**
 * Asks each staff member for their own six-digit access code before the staff area opens. The database
 * decides everything (account, current role, code, lockouts); this screen only collects the entry.
 * While the personal-code records are not installed it shows the staff area exactly as before.
 */
export function StaffCodeGate({ children, onUnlockedChange }: { children: ReactNode; onUnlockedChange?: (unlocked: boolean) => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ["staff-code-status", user?.id];
  const status = useQuery({ queryKey: key, enabled: !!user, queryFn: useServerFn(getStaffCodeStatus), staleTime: 0, gcTime: 0, refetchOnWindowFocus: true, refetchInterval: 60_000, retry: false });
  const verify = useServerFn(verifyStaffCode), create = useServerFn(setStaffCode), recover = useServerFn(recoverStaffCode), askReset = useServerFn(requestStaffCodeReset);
  const [mode, setMode] = useState<"enter" | "forgot-verify" | "forgot-new" | "forgot-ask">("enter");
  const [code, setCode] = useState(""), [confirm, setConfirm] = useState(""), [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const s = status.data;
  const wait = useLockout(lockedUntil ?? (s?.installed ? s.locked_until : null));
  const clear = () => { setCode(""); setConfirm(""); setTotp(""); };
  const screen = staffGateScreen(s ?? null);
  const unlocked = screen === "open";
  useEffect(() => { onUnlockedChange?.(unlocked); }, [onUnlockedChange, unlocked]);

  if (status.isPending) return <p role="status" className="p-6 text-sm text-muted-foreground">Checking staff access…</p>;
  if (status.isError || !s) return <div role="alert" className="mx-auto max-w-sm space-y-3 p-6 text-center"><p className="text-sm">Staff access could not be checked, so the staff area stays closed.</p><Button variant="outline" onClick={() => void status.refetch()}>Try again</Button></div>;
  if (unlocked) return <>{children}</>;
  if (screen === "not_staff" || !s.installed) return <p role="alert" className="p-8 text-center text-sm text-muted-foreground">Staff access required.</p>;

  const finish = async (res: StaffCodeResult) => {
    clear();
    if (res.ok) { setError(null); setLockedUntil(null); setMode("enter"); await qc.invalidateQueries({ queryKey: key }); return; }
    if (res.reason === "reverify") setMode("forgot-verify");
    setLockedUntil(res.reason === "locked" ? res.locked_until ?? null : null);
    setError(staffCodeFailureText(res));
  };
  const run = async (work: () => Promise<StaffCodeResult>) => {
    setBusy(true); setError(null);
    try { await finish(await work()); } catch { clear(); setError("The check could not be completed. Nothing was unlocked. Please try again."); } finally { setBusy(false); }
  };
  const creating = screen === "create_code" || mode === "forgot-new";
  const isOwner = s.role === "owner";
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, STAFF_CODE_LENGTH);
  const requestReset = async () => {
    setBusy(true); setError(null);
    try {
      const res = await askReset();
      if (res.ok || res.reason === "pending") { setMode("enter"); await qc.invalidateQueries({ queryKey: key }); }
      else setError(staffCodeFailureText(res));
    } catch { setError("The request could not be sent. Nothing was changed. Please try again."); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault(); if (busy) return;
    if (mode === "forgot-ask") { void requestReset(); return; }
    if (mode === "forgot-verify") {
      void (async () => {
        setBusy(true); setError(null);
        const { data: f } = await supabase.auth.mfa.listFactors();
        const factor = f?.totp?.find((x) => x.status === "verified");
        const res = factor ? await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp.trim() }) : { error: new Error("none") };
        setBusy(false); setTotp("");
        if (res.error) { setError("That authenticator code didn't work. Check the app and try again."); return; }
        setMode("forgot-new");
      })();
      return;
    }
    if (creating) {
      const problem = staffCodeProblem(code, confirm);
      if (problem) { setError(problem); return; }
      void run(() => (mode === "forgot-new" ? recover({ data: { code, confirm } }) : create({ data: { code, confirm } })));
      return;
    }
    void run(() => verify({ data: { code } }));
  };

  const title = mode === "forgot-ask" ? "Ask the Owner for a reset" : mode === "forgot-verify" ? "Confirm it's you" : creating ? (mode === "forgot-new" ? "Create a new access code" : "Create your personal access code") : "Enter your personal access code";
  return (
    <form onSubmit={submit} data-testid="staff-code-gate" className="mx-auto mt-6 max-w-sm space-y-4 rounded-xl border bg-card p-5" autoComplete="off">
      <div className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-primary" /><h2 className="font-semibold">{title}</h2></div>
      {mode === "forgot-ask" ? (
        <p className="text-sm text-muted-foreground">Only the Owner can approve a reset. Until then your current code stays in place. Once approved, your old code stops working and you create a new one here.</p>
      ) : mode === "forgot-verify" ? (
        <>
          <p className="text-sm text-muted-foreground">Enter the current 6-digit code from your authenticator app. You then have 10 minutes to choose a new authorization code. Your old one stops working.</p>
          <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Authenticator app code" value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))} />
        </>
      ) : creating ? (
        <>
          <p className="text-sm text-muted-foreground">{s.was_reset && mode !== "forgot-new" ? "The Owner reset your code, so your old one no longer works. " : ""}This code is yours alone. It is never shown to anyone, the Owner included, and it only works together with your own sign-in. Choose {STAFF_CODE_LENGTH} digits.</p>
          <Input type="password" inputMode="numeric" maxLength={STAFF_CODE_LENGTH} autoComplete="new-password" aria-label="New access code" placeholder="6 digits" value={code} onChange={(e) => setCode(digits(e.target.value))} />
          <Input type="password" inputMode="numeric" maxLength={STAFF_CODE_LENGTH} autoComplete="new-password" aria-label="Enter the new code again" placeholder="Enter it again" value={confirm} onChange={(e) => setConfirm(digits(e.target.value))} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Your personal code is needed each time you open the staff area on a device.</p>
          <Input type="password" inputMode="numeric" maxLength={STAFF_CODE_LENGTH} autoComplete="off" aria-label="Access code" placeholder="6 digits" value={code} disabled={!!wait} onChange={(e) => setCode(digits(e.target.value))} />
          {s.reset_pending && <p role="status" className="rounded-md bg-muted p-2 text-sm">Your reset request is waiting for the Owner. Your current code still works until it is approved.</p>}
        </>
      )}
      {wait && mode === "enter" && !creating ? <p role="alert" className="text-sm font-semibold text-destructive">Too many wrong tries. Try again in {wait}.</p> : error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={busy || (mode === "forgot-ask" ? false : mode === "forgot-verify" ? totp.length !== 6 : creating ? !code || !confirm : code.length !== STAFF_CODE_LENGTH || !!wait)}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "forgot-ask" ? "Send request to the Owner" : mode === "forgot-verify" ? "Continue" : creating ? "Save code" : "Unlock"}
      </Button>
      {s.has_code && mode === "enter" && !s.reset_pending && <button type="button" onClick={() => { clear(); setError(null); setMode(isOwner ? "forgot-verify" : "forgot-ask"); }} className="min-h-11 w-full text-sm font-semibold text-primary">Forgot your code?</button>}
      {mode !== "enter" && <button type="button" onClick={() => { clear(); setError(null); setMode("enter"); }} className="min-h-11 w-full text-sm font-semibold text-muted-foreground">Cancel</button>}
    </form>
  );
}
