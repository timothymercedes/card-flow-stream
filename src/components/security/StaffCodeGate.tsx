import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStaffCodeStatus, recoverStaffCode, setStaffCode, verifyStaffCode } from "@/lib/staffCode.functions";
import { lockWait, staffCodeFailureText, staffCodeProblem, STAFF_CODE_MIN, type StaffCodeResult } from "@/lib/staffCode";

/** Counts down a temporary lockout and reports when it has ended. */
function useLockout(until: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!until) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [until]);
  return until && new Date(until).getTime() > now ? lockWait(until, now) : null;
}

/**
 * Asks each staff member for their own authorization code before the staff area opens. The database
 * decides everything (account, current role, code, lockouts); this screen only collects the entry.
 * While the personal-code records are not installed it shows the staff area exactly as before.
 */
export function StaffCodeGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ["staff-code-status", user?.id];
  const status = useQuery({ queryKey: key, enabled: !!user, queryFn: useServerFn(getStaffCodeStatus), staleTime: 0, gcTime: 0, refetchOnWindowFocus: true, refetchInterval: 60_000, retry: false });
  const verify = useServerFn(verifyStaffCode), create = useServerFn(setStaffCode), recover = useServerFn(recoverStaffCode);
  const [mode, setMode] = useState<"enter" | "forgot-verify" | "forgot-new">("enter");
  const [code, setCode] = useState(""), [confirm, setConfirm] = useState(""), [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const s = status.data;
  const wait = useLockout(lockedUntil ?? (s?.installed ? s.locked_until : null));
  const clear = () => { setCode(""); setConfirm(""); setTotp(""); };

  if (status.isPending) return <p role="status" className="p-6 text-sm text-muted-foreground">Checking staff access…</p>;
  if (status.isError || !s) return <div role="alert" className="mx-auto max-w-sm space-y-3 p-6 text-center"><p className="text-sm">Staff access could not be checked, so the staff area stays closed.</p><Button variant="outline" onClick={() => void status.refetch()}>Try again</Button></div>;
  if (!s.installed || (s.is_staff && s.unlocked)) return <>{children}</>;
  if (!s.is_staff) return <p role="alert" className="p-8 text-center text-sm text-muted-foreground">Staff access required.</p>;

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
  const creating = !s.has_code || mode === "forgot-new";
  const submit = (e: FormEvent) => {
    e.preventDefault(); if (busy) return;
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

  const title = mode === "forgot-verify" ? "Confirm it's you" : creating ? (mode === "forgot-new" ? "Create a new authorization code" : "Create your authorization code") : "Enter your authorization code";
  return (
    <form onSubmit={submit} data-testid="staff-code-gate" className="mx-auto mt-6 max-w-sm space-y-4 rounded-xl border bg-card p-5" autoComplete="off">
      <div className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-primary" /><h2 className="font-semibold">{title}</h2></div>
      {mode === "forgot-verify" ? (
        <>
          <p className="text-sm text-muted-foreground">Enter the current 6-digit code from your authenticator app. You then have 10 minutes to choose a new authorization code. Your old one stops working.</p>
          <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" aria-label="Authenticator app code" value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))} />
        </>
      ) : creating ? (
        <>
          <p className="text-sm text-muted-foreground">{s.was_reset && mode !== "forgot-new" ? "The Owner reset your code, so your old one no longer works. " : ""}This code is yours alone. It is never shown to anyone, the Owner included, and it only works together with your own sign-in. Use at least {STAFF_CODE_MIN} characters.</p>
          <Input type="password" autoComplete="new-password" aria-label="New authorization code" placeholder="New code" value={code} onChange={(e) => setCode(e.target.value)} />
          <Input type="password" autoComplete="new-password" aria-label="Enter the new code again" placeholder="Enter it again" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Your personal code is needed each time you open the staff area on a device.</p>
          <Input type="password" autoComplete="off" aria-label="Authorization code" placeholder="Your code" value={code} disabled={!!wait} onChange={(e) => setCode(e.target.value)} />
        </>
      )}
      {wait && mode === "enter" && !creating ? <p role="alert" className="text-sm font-semibold text-destructive">Too many wrong tries. Try again in {wait}.</p> : error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={busy || (mode === "forgot-verify" ? totp.length !== 6 : creating ? !code || !confirm : !code || !!wait)}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "forgot-verify" ? "Continue" : creating ? "Save code" : "Unlock"}
      </Button>
      {s.has_code && mode === "enter" && <button type="button" onClick={() => { clear(); setError(null); setMode("forgot-verify"); }} className="min-h-11 w-full text-sm font-semibold text-primary">Forgot your code?</button>}
      {mode !== "enter" && <button type="button" onClick={() => { clear(); setError(null); setMode("enter"); }} className="min-h-11 w-full text-sm font-semibold text-muted-foreground">Cancel</button>}
    </form>
  );
}
