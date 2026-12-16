import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { KeyRound, LifeBuoy, LogOut, Phone, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmSafeFn, getSafeExitDueFn, meetingEndedFn, safeExitReportFn, setSafetyCodeFn } from "@/lib/safeExit.functions";
import { attemptsMessage, safetyCodeProblem, type SafeExitDue, type SafeExitState } from "@/lib/safeExit";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useAuth } from "@/hooks/useAuth";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);
const EMERGENCY = "If you are in immediate danger, call 911 now. PullBid Live staff are not an emergency service and do not watch pickups live.";

/** Step before arrival: create a private personal safety code for this appointment (twice, to confirm). */
export function SafetyCodeSetup({ orderId, state, onDone }: { orderId: string; state: SafeExitState; onDone: () => void }) {
  useTxLanguage();
  const save = useServerFn(setSafetyCodeFn);
  const [a, setA] = useState(""), [b, setB] = useState(""), [busy, setBusy] = useState(false);
  const mineSet = state.status !== "awaiting_code";
  if (!state.windowOpen) {
    return <p className="text-xs text-muted-foreground">{tx("Confirm an appointment first to prepare your private safety code. Codes are never blocked by the scheduled clock.")}</p>;
  }
  if (mineSet) return <p className="text-xs"><ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-primary" />{tx(state.otherCodeSet ? "Both safety codes are set." : "Your safety code is set. Waiting for the other person to set theirs — check-in opens when they do. You never have to stay anywhere you feel unsafe.")}</p>;
  async function submit() {
    const problem = safetyCodeProblem(a);
    if (problem) return toast.error(tx(problem));
    if (a !== b) return toast.error(tx("The two codes don't match."));
    setBusy(true);
    const r = await save({ data: { orderId, code: a } }).catch(() => ({ ok: false as const, error: "That didn't go through. Please try again." }));
    setBusy(false);
    if (!r.ok) return toast.error(tx(r.error));
    setA(""); setB(""); toast.success(tx("Safety code saved. Remember it — you'll need it to confirm you left safely.")); onDone();
  }
  return (
    <div className="space-y-2 rounded-lg border border-gold/50 bg-gold/5 p-3">
      <p className="flex items-center gap-1 text-xs font-bold"><KeyRound className="h-4 w-4 text-gold" />{tx("Create your PullBid Safe Exit code")}</p>
      <p className="text-[11px] text-muted-foreground">{tx("A private 6-digit code only you know, for this appointment only. After the meeting you'll enter it to confirm you left safely. It is not the handover code, nobody else can see it — not the other person, not staff — and it can't be changed once saved.")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input inputMode="numeric" autoComplete="off" type="password" aria-label={tx("New safety code")} placeholder={tx("6-digit code")} value={a} onChange={(e) => setA(digits(e.target.value))} />
        <Input inputMode="numeric" autoComplete="off" type="password" aria-label={tx("Repeat safety code")} placeholder={tx("Repeat code")} value={b} onChange={(e) => setB(digits(e.target.value))} />
      </div>
      <Button size="sm" disabled={busy || a.length !== 6 || b.length !== 6} onClick={submit}>{tx("Save my safety code")}</Button>
    </div>
  );
}

/** "The meeting is over" — starts both people's safe-departure check (also used when no purchase happens). */
export function MeetingEndedButton({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const end = useServerFn(meetingEndedFn);
  const [busy, setBusy] = useState(false);
  return <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
    setBusy(true); const r = await end({ data: { orderId } }).catch(() => ({ ok: false as const, error: "That didn't go through. Please try again." })); setBusy(false);
    if (!r.ok) return toast.error(tx(r.error));
    toast.success(tx("Meeting ended. Separate, get somewhere safe, then confirm with your safety code.")); onDone();
  }}>{tx("The meeting has ended")}</Button>;
}

/** The Safe Exit screen: own code only, three attempts, unsafe report, emergency, support and recovery always reachable. */
export function SafeExitScreen({ orderId, title, status, attemptsLeft, onDone }: { orderId: string; title: string; status: "due" | "locked" | string; attemptsLeft: number; onDone: () => void }) {
  useTxLanguage();
  const confirm = useServerFn(confirmSafeFn), report = useServerFn(safeExitReportFn);
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [left, setLeft] = useState(attemptsLeft), [locked, setLocked] = useState(status === "locked");
  const [unsafeShown, setUnsafeShown] = useState(false);
  useEffect(() => { setLeft(attemptsLeft); setLocked(status === "locked"); }, [attemptsLeft, status]);
  async function submit() {
    setBusy(true);
    const r = await confirm({ data: { orderId, code } }).catch(() => ({ ok: false as const, error: "That didn't go through. Please try again." }));
    setBusy(false); setCode("");
    if (!r.ok) return toast.error(tx(r.error));
    if (r.confirmed) { toast.success(tx("Safe departure confirmed. Thank you.")); onDone(); return; }
    setLeft(r.attemptsLeft); setLocked(r.locked);
    toast.error(tx(attemptsMessage(r.attemptsLeft)));
    if (r.locked) onDone();
  }
  async function send(kind: "unsafe" | "recovery_request") {
    setBusy(true);
    const r = await report({ data: { orderId, kind, note: null } }).catch(() => ({ ok: false as const, error: "That didn't go through. Please try again." }));
    setBusy(false);
    if (kind === "unsafe") setUnsafeShown(true);
    if (!r.ok) return toast.error(tx(r.error));
    toast.success(tx(kind === "unsafe" ? "PullBid Live staff have been alerted. If you are in danger, call 911." : "Recovery requested. A staff member will contact you to verify it's you."));
  }
  return (
    <section aria-label={tx("PullBid Safe Exit")} className="space-y-3 rounded-xl border border-gold/60 bg-background p-4">
      <p className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-gold" />{tx("PullBid Safe Exit")}</p>
      <p className="text-xs text-muted-foreground">{title} · {tx("Separate from the other person and get to a safe place first. Then enter the private safety code you created before the meeting.")}</p>
      {locked ? (
        <p className="rounded-lg bg-destructive/10 p-2 text-xs font-semibold text-destructive">{tx(attemptsMessage(0))}</p>
      ) : (
        <div className="space-y-2">
          <Input inputMode="numeric" autoComplete="off" type="password" aria-label={tx("Your safety code")} placeholder={tx("6-digit safety code")} value={code} onChange={(e) => setCode(digits(e.target.value))} />
          <p className="text-[11px] text-muted-foreground">{tx("{{n}} of 3 attempts remaining", { n: String(left) })}</p>
          <Button className="w-full" disabled={busy || code.length !== 6} onClick={submit}>{tx("Confirm I'm Safe")}</Button>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="destructive" disabled={busy} onClick={() => send("unsafe")}><ShieldAlert className="mr-1 h-4 w-4" />{tx("I Feel Unsafe")}</Button>
        <Button variant="outline" asChild><a href="tel:911"><Phone className="mr-1 h-4 w-4" />{tx("Call 911")}</a></Button>
        <Button variant="outline" asChild><Link to="/support"><LifeBuoy className="mr-1 h-4 w-4" />{tx("Contact Support")}</Link></Button>
        <Button variant="outline" disabled={busy} onClick={() => send("recovery_request")}><KeyRound className="mr-1 h-4 w-4" />{tx("Forgot my code — secure recovery")}</Button>
      </div>
      {unsafeShown && <p className="rounded-lg bg-destructive/10 p-2 text-xs font-semibold text-destructive">{tx(EMERGENCY)}</p>}
      <p className="text-[11px] text-muted-foreground">{tx("Entering your code records that you said you left; it can't prove you are safe. Only you can confirm for yourself.")} {tx(EMERGENCY)}</p>
    </section>
  );
}

/** App-wide: while a safe-departure confirmation is due, ordinary activity waits behind this screen. Emergency, support, order info and sign-out stay open. */
export function SafeExitGuard() {
  const { user, signOut } = useAuth();
  const read = useServerFn(getSafeExitDueFn);
  const [due, setDue] = useState<SafeExitDue[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!user) { setDue([]); return; }
    let live = true;
    read().then((d) => { if (live) setDue(d); }).catch(() => {});
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    const f = () => setTick((x) => x + 1);
    window.addEventListener("focus", f);
    return () => { live = false; clearInterval(t); window.removeEventListener("focus", f); };
  }, [user, tick, read]);
  const first = due[0];
  if (!first) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={tx("Confirm your safe departure")} className="fixed inset-0 z-[90] overflow-y-auto bg-background/95 p-4 backdrop-blur-sm">
      <div className="mx-auto mt-6 max-w-md space-y-3">
        <SafeExitScreen orderId={first.orderId} title={first.title} status={first.status} attemptsLeft={first.attemptsLeft} onDone={() => setTick((x) => x + 1)} />
        <div className="flex flex-wrap gap-2 text-xs">
          <a href={first.role === "buyer" ? `/orders?pickup=${first.orderId}` : `/store?section=orders&tab=pickup&order=${first.orderId}`} className="rounded-lg bg-muted px-3 py-2 font-semibold">{tx("View order and appointment")}</a>
          <button type="button" onClick={() => void signOut()} className="inline-flex items-center gap-1 rounded-lg bg-muted px-3 py-2 font-semibold"><LogOut className="h-3.5 w-3.5" />{tx("Sign out")}</button>
        </div>
        <p className="text-[11px] text-muted-foreground">{tx("The rest of the app is paused until you confirm or staff complete a secure recovery. This never stops you from leaving, calling for help or using your phone.")}</p>
      </div>
    </div>
  );
}
