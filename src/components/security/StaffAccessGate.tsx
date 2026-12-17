import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Lock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { checkStaffAccessFn, endStaffAccessFn } from "@/lib/staffAccess.functions";
import { STAFF_ACCESS_MINUTES, STAFF_ACCESS_MIN_REASON, accessEndedText, accessMinutesLeft, reasonLooksMeaningful } from "@/lib/staffAccess";

export type StaffAccess = { session: string; expiresAt: string };

/**
 * The recorded access a Staff Portal screen is working under. It exists only inside that screen; ordinary pages never
 * provide it, so their picture and video requests are those of a regular member.
 */
const StaffAccessSession = createContext<string | null>(null);
export const StaffAccessSessionProvider = StaffAccessSession.Provider;
/** Extra request header naming the access, or nothing outside the Staff Portal. */
export function useStaffAccessHeaders(): Record<string, string> {
  const session = useContext(StaffAccessSession);
  return session ? { "X-Staff-Access": session } : {};
}

/**
 * Keeps one granted access honest: the server is asked every minute whether it is still open, and it is kept alive
 * only when the staff member actually used the page since the last question. When the server says it ended
 * (30 minutes idle, signed out, role removed, locked), `onEnded` closes the section on screen.
 */
export function useStaffAccessKeepAlive(access: StaffAccess | null, onChange: (next: StaffAccess | null, endedBecause?: string) => void) {
  const check = useServerFn(checkStaffAccessFn);
  const used = useRef(false);
  const change = useRef(onChange); change.current = onChange;
  const session = access?.session ?? null;
  useEffect(() => {
    if (!session) return;
    let stopped = false;
    const mark = () => { used.current = true; };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true, capture: true });
    const ask = async () => {
      const active = used.current; used.current = false;
      try {
        const r = await check({ data: { session, active } });
        if (stopped) return;
        if (r.active) change.current({ session, expiresAt: r.expiresAt }); else change.current(null, r.reason);
      } catch { /* an unreachable server is not an answer; the next question decides */ }
    };
    const timer = window.setInterval(() => { void ask(); }, 60_000);
    const visible = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", visible);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", visible); for (const e of events) window.removeEventListener(e, mark, { capture: true }); };
  }, [session, check]);
}

/** The form every restricted section shows while locked. Typing alone opens nothing; only the button asks the server. */
export function StaffAccessForm({ title, about, busy, error, ended, onSubmit, testId }: {
  title: string; about: ReactNode; busy: boolean; error?: string | null; ended?: string | null; onSubmit: (reason: string) => void; testId?: string;
}) {
  const [reason, setReason] = useState("");
  const ok = reasonLooksMeaningful(reason);
  return (
    <form className="mx-auto w-full max-w-2xl rounded-xl border border-primary/40 bg-card p-4" data-testid={testId ?? "staff-access-gate"}
      onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onSubmit(reason.trim()); }}>
      <h2 className="flex items-center gap-2 text-base font-semibold"><Lock className="h-5 w-5 shrink-0 text-primary" aria-hidden />{title}</h2>
      <div className="mt-1 text-sm text-muted-foreground">{about}</div>
      {ended && <p role="status" className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm">{ended}</p>}
      <label className="mt-3 block text-sm font-semibold" htmlFor={`${testId ?? "staff-access"}-reason`}>Business reason (required, recorded)</label>
      <Textarea id={`${testId ?? "staff-access"}-reason`} className="mt-1" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)}
        placeholder="Example: reviewing report #1234 about a removed post" aria-describedby={`${testId ?? "staff-access"}-hint`} />
      <p id={`${testId ?? "staff-access"}-hint`} className="mt-1 text-xs text-muted-foreground">
        At least {STAFF_ACCESS_MIN_REASON} characters. Nothing opens until you press the button and the server records your reason. Access then lasts {STAFF_ACCESS_MINUTES} minutes without activity.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <Button type="submit" className="mt-3 min-h-11 w-full sm:w-auto" disabled={busy || !ok}>{busy ? "Recording your reason…" : "Submit Reason & Grant Access"}</Button>
    </form>
  );
}

/** Shown while access is open: confirmation, time left, and a way to lock the section again. */
export function StaffAccessBanner({ access, label, onLocked }: { access: StaffAccess; label: string; onLocked: () => void }) {
  const end = useServerFn(endStaffAccessFn);
  const [now, setNow] = useState(() => Date.parse(access.expiresAt) - STAFF_ACCESS_MINUTES * 60_000);
  useEffect(() => { setNow(Date.now()); const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, [access.expiresAt]);
  const left = accessMinutesLeft(access.expiresAt, now);
  return (
    <div role="status" data-testid="staff-access-granted" className="mx-auto grid w-full max-w-2xl grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">
      <p className="min-w-0"><ShieldCheck className="mr-1 inline h-4 w-4 text-emerald-500" aria-hidden /><strong>Access granted and recorded.</strong> {label} Closes after {STAFF_ACCESS_MINUTES} minutes without activity{left ? ` (about ${left} min left)` : ""}.</p>
      <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => { void end({ data: { session: access.session, why: "manual" } }).finally(onLocked); }}>Lock now</Button>
    </div>
  );
}

export { accessEndedText };
