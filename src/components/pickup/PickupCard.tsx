import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { samplePickupPosition, type PickupReading } from "@/lib/pickupLocation";
import { toast } from "sonner";
import { CheckCircle2, Circle, MapPin, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PickupHandoffPanel, usePickupHandoffs } from "@/components/PickupHandoffPanel";
import { addressAccessFn, answerAppointmentFn, meetingAddressFn, mutualFindFn, pickupLocationFn, pickupStepFn, proposeAppointmentFn, rejectItemFn, reportUnsafeFn, respondCaseFn, safetyAnswerFn } from "@/lib/pickupCenter.functions";
import { ADDRESS_REASONS, ARRIVAL_REASONS, BLOCKER_LABELS, CASE_LABELS, REJECTION_REASONS, SAFETY_ANSWERS, appointmentTimePassed, canConfirmFound, effectiveDeadline, money, pickupStep, safetyAnswerMessage, type PickupSummary, type SafetyAnswer } from "@/lib/pickupCenter";
import { useRun, when } from "./PickupKit";
import { LiveCheck, type LiveCheckFrom } from "./LiveCheck";
import { MeetingEndedButton, SafeExitScreen, SafetyCodeSetup } from "./SafeExit";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";

const STEPS: { label: string; blockers: string[] }[] = [
  { label: "Appointment", blockers: ["appointment"] }, { label: "ID check", blockers: ["identity"] }, { label: "Safety selfie", blockers: ["liveness"] },
  { label: "Safety codes", blockers: ["safety_codes"] }, { label: "Both arrive", blockers: ["buyer_arrival", "seller_arrival"] }, { label: "Buyer inspects", blockers: ["buyer_acceptance"] }, { label: "Handover code", blockers: [] },
];

/** One pickup, shown as the single next thing this person has to do. Every button asks the server; nothing is decided here. */
export function PickupCard({ p, onChanged, from = "pickup" }: { p: PickupSummary; onChanged: () => void; from?: "orders" | "store" | "pickup" }) {
  useTxLanguage();
  const now = useNow(true);
  const step = pickupStep(p, now);
  const timePassed = appointmentTimePassed(p, now);
  const { busy, run } = useRun(onChanged);
  const propose = useServerFn(proposeAppointmentFn), answer = useServerFn(answerAppointmentFn), doStep = useServerFn(pickupStepFn);
  const address = useServerFn(meetingAddressFn), locate = useServerFn(pickupLocationFn), reject = useServerFn(rejectItemFn);
  const unsafe = useServerFn(reportUnsafeFn), respond = useServerFn(respondCaseFn), checkIn = useServerFn(safetyAnswerFn);
  const findMutual = useServerFn(mutualFindFn), setAccess = useServerFn(addressAccessFn);
  const [releasing, setReleasing] = useState(false);
  const arrivalActive = useRef(false);
  const [locating, setLocating] = useState(false);
  const [locationInfo, setLocationInfo] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [postponing, setPostponing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [shownAvailable, setShownAvailable] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(REJECTION_REASONS[0]?.value ?? "other");
  const [statement, setStatement] = useState("");
  const [reply, setReply] = useState("");
  const [counter, setCounter] = useState(false);
  const handoffs = usePickupHandoffs(step === "handover" || step === "complete" ? [p.orderId] : []);
  const open = !["closed", "complete", "safe_exit"].includes(step);
  const seller = p.role === "seller";
  const codesMissing = !!p.appointment && (!p.safeExit || p.safeExit.status === "awaiting_code" || !p.safeExit.otherCodeSet);
  const shownBlockers = codesMissing ? [...p.blockers, "safety_codes"] : p.blockers;
  const liveFrom: LiveCheckFrom = from === "pickup" ? (seller ? "pickup_seller" : "pickup_buyer") : from;
  const otherName = p.counterpart ? `@${p.counterpart}` : tx(seller ? "the buyer" : "the seller");
  // Keep both people's screens in step: refresh every 15 seconds while the pickup is open, and as soon as this tab is
  // looked at again, so one person's action shows on the other person's screen without a reload.
  useEffect(() => {
    if (!open) return;
    const t = setInterval(onChanged, 15_000);
    const back = () => { if (document.visibilityState === "visible") onChanged(); };
    document.addEventListener("visibilitychange", back); window.addEventListener("focus", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [p.orderId, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const status = (b: string) => !p.blockers.includes(b);
  const nextLine = waitingLine(step, seller, p, otherName);
  const deadline = effectiveDeadline(p);

  async function showAddress() {
    const r = await address({ data: { orderId: p.orderId } });
    if (!r.ok) { toast.error(tx(r.error)); return; }
    setShownAvailable(r.available);
    setShown(r.available ? (r.address ?? tx("The seller set a map point without a written address.")) : tx(ADDRESS_REASONS[r.reason] ?? "The address isn't available right now."));
  }
  async function arrive() {
    if (arrivalActive.current) return;
    arrivalActive.current = true; setLocating(true); setLocationInfo("Improving your location for up to 30 seconds. Stay outdoors with precise location enabled.");
    try {
      const reading = await samplePickupPosition((r: PickupReading) => setLocationInfo(`Location accuracy: ±${Math.round(r.accuracyM)} metres. Checking for a better reading…`));
      await run(async () => {
        const r = await locate({ data: { orderId: p.orderId, reading, arriving: true } });
        if (!r.ok) { setLocationInfo(r.error); return r; }
        const detail = r.arrived ? "Arrival recorded." : ARRIVAL_REASONS[r.reason ?? ""] ?? "You're not at the meeting place yet.";
        setLocationInfo(`${detail}${r.distanceFt == null ? "" : ` Distance: ${Math.round(r.distanceFt)} feet.`} Accuracy: ±${Math.round(reading.accuracyM)} metres.`);
        return r.arrived ? { ok: true } : { ok: false, error: detail };
      }, "Arrival recorded.");
    } catch (e) { setLocationInfo(e instanceof Error ? e.message : "We couldn't read your location. Allow precise location and try again."); }
    finally { arrivalActive.current = false; setLocating(false); }
  }
  async function answerSafety(value: SafetyAnswer) {
    setChecking(false);
    let message = "";
    const ok = await run(async () => {
      const r = await checkIn({ data: { orderId: p.orderId, answer: value, note: null } });
      if (r.ok) message = safetyAnswerMessage(value, p.role, r.extended);
      return r;
    });
    if (ok && message) (value === "unsafe" ? toast.warning : toast.success)(tx(message), { duration: value === "unsafe" ? 20000 : 6000 });
  }
  // Meeting address: the seller decides; the server enforces every rule and the address is fetched only on request.
  const mode = p.addressMode ?? "automatic";
  const buyerSelfieDone = seller ? p.progress?.otherLive === true : p.progress?.myLive === true;
  const changeAccess = (next: "automatic" | "released" | "disabled", done: string) => run(async () => { const r = await setAccess({ data: { orderId: p.orderId, mode: next } }); if (r.ok) { setShown(null); setShownAvailable(false); } return r; }, done);
  const addressPanel = p.appointment?.status === "confirmed" && ["live_check", "wait_live", "safety_code", "arrive", "wait_other"].includes(step) && (
    <div data-testid="address-access" className="space-y-2 rounded-lg border border-border p-2">
      <p className="flex items-center gap-1 text-xs font-semibold"><MapPin className="h-3.5 w-3.5 shrink-0" />{tx("Meeting address")}</p>
      <p data-testid="address-access-status" className="text-xs">
        {mode === "released" ? tx(seller ? "You released the address to the buyer." : "The seller has released the meeting address to you.")
          : mode === "disabled" ? tx(seller ? "You turned off the buyer's access to the address. It will not be shown automatically." : "The seller has turned off access to the meeting address.")
          : tx(seller ? "Hidden from the buyer. It is shown automatically 10 minutes before the appointment once both safety selfies are saved." : "Hidden for now. It appears 10 minutes before the appointment once both safety selfies are saved, unless the seller releases it earlier.")}
      </p>
      {shown && <p data-testid={shownAvailable ? "meeting-address" : "meeting-address-unavailable"} className="rounded-lg bg-muted/50 p-2 text-xs font-semibold">{shown}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={showAddress}><MapPin className="mr-1 h-3.5 w-3.5" />{tx("Show meeting address")}</Button>
        {seller && mode !== "released" && <Button size="sm" disabled={busy || !buyerSelfieDone} onClick={() => setReleasing(true)}>{tx("Release Meeting Address")}</Button>}
        {seller && mode !== "disabled" && <Button size="sm" variant="outline" disabled={busy} onClick={() => changeAccess("disabled", "Address access turned off. The buyer was notified.")}>{tx("Disable Address Access")}</Button>}
        {seller && mode === "disabled" && <Button size="sm" variant="outline" disabled={busy} onClick={() => changeAccess("automatic", "Automatic release is back on. The buyer was notified.")}>{tx("Turn automatic release back on")}</Button>}
      </div>
      {seller && mode !== "released" && !buyerSelfieDone && <p className="text-xs text-muted-foreground">{tx("You can release the address as soon as the buyer has saved their safety selfie for this appointment.")}</p>}
      <AlertDialog open={releasing} onOpenChange={setReleasing}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("Release the meeting address now?")}</AlertDialogTitle>
            <AlertDialogDescription>{tx("The buyer will be able to see the exact meeting address right away. You can disable access later, but that cannot erase information the buyer has already seen or saved.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("Keep it hidden")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void changeAccess("released", "Address released. The buyer was notified."); }}>{tx("Release Meeting Address")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
  const together = ["inspect", "handover"].includes(step);
  const scheduleForm = (
    <div className="space-y-2">
      <label className="block text-xs font-semibold">{tx("Date and time")}
        <Input type="datetime-local" className="mt-1" value={startsAt} min={localInput(now + 10 * 60_000)} max={!p.appointment && !p.postponedAt ? localInput(Date.parse(deadline)) : undefined} onChange={(e) => setStartsAt(e.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">{!p.appointment && !p.postponedAt && <>{tx("Pick up by")} {when(deadline)}. </>}{tx("Choose a time at least 10 minutes from now so both of you have time for the safety selfie.")}</p>
      {seller && <p className="text-xs text-muted-foreground">{tx("The meeting place is the pickup place fixed when this order was paid. It stays hidden until you release it or 10 minutes before the appointment.")}</p>}
      <Button size="sm" disabled={busy || !startsAt}
        onClick={() => run(async () => {
          const at = startsAt ? new Date(startsAt) : null;
          if (!at || Number.isNaN(at.getTime())) return { ok: false, error: "Choose a date and time first." };
          if (at.getTime() < Date.now() + 10 * 60_000) return { ok: false, error: "Choose a time at least 10 minutes from now." };
          if (!p.appointment && !p.postponedAt && at.getTime() > new Date(deadline).getTime()) return { ok: false, error: "The pickup must happen before the deadline." };
          return propose({ data: { orderId: p.orderId, startsAt: at.toISOString(), place: null } });
        }, tx("Time proposed."))}>{tx("Propose this time")}</Button>
    </div>
  );

  return (
    <article className="pb-panel min-w-0 space-y-3 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold">{p.title}</h3>
          <p className="text-xs text-muted-foreground">{tx(seller ? "You are selling" : "You are buying")} · {money(p.merchandiseCents)}{!seller && p.protectionFeeCents > 0 ? ` · ${tx("protection fee")} ${money(p.protectionFeeCents)}` : ""}</p>
        </div>
        <span className="pb-chip shrink-0 text-[10px] font-bold uppercase">{tx(step === "complete" ? "Picked up" : step === "closed" ? "Closed" : step === "paused" ? "Paused" : "In progress")}</span>
      </div>
      {open && (
        <ol className="grid grid-cols-2 gap-1 text-[11px] sm:grid-cols-3">
          {STEPS.map((s, i) => {
            const done = i === 6 ? false : !s.blockers.some((b) => shownBlockers.includes(b)) && !(i > 0 && !p.appointment);
            return <li key={s.label} className={`flex items-center gap-1 ${done ? "text-foreground" : "text-muted-foreground"}`}>{done ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> : <Circle className="h-3.5 w-3.5" />}{tx(s.label)}</li>;
          })}
        </ol>
      )}
      {p.appointment && open && (
        <div className={`rounded-lg border p-3 text-xs border-gold/40 bg-gold/5`} data-testid="appointment-banner">
          <p className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-bold">{tx("Confirmed appointment")}: {when(p.appointment.startsAt)}</span><span className={`font-semibold text-gold`}>{countdown(p, now)}</span></p>
          {p.counterpart && <p className="mt-1 text-muted-foreground">{tx(seller ? "Buyer" : "Seller")}: @{p.counterpart}</p>}
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
            {(["buyer", "seller"] as const).map((who) => (
              <div key={who} className="rounded-md bg-background/60 p-2">
                <p className="font-bold">{tx(who === "buyer" ? "Buyer" : "Seller")}{who === p.role ? ` (${tx("you")})` : ""}</p>
                <Tick ok={status("identity")} label="ID check" />
                <Tick ok={p.progress ? (who === p.role ? p.progress.myLive : p.progress.otherLive) : status("liveness")} label="Safety selfie" />
                <Tick ok={who === p.role ? !!p.safeExit && p.safeExit.status !== "awaiting_code" : !!p.safeExit?.otherCodeSet} label="Safety code" />
                <Tick ok={status(who === "buyer" ? "buyer_arrival" : "seller_arrival")} label="At the location" />
                {who === "buyer" && <Tick ok={!!p.acceptedAt} label="Item accepted" />}
              </div>
            ))}
          </div>
          {timePassed && <p className="mt-2" role="status">{tx("Your scheduled appointment time has passed. You can still complete your pickup or arrange a new meeting time.")}</p>}
          {nextLine && <p className="mt-2 font-semibold">{tx(nextLine)}</p>}
        </div>
      )}
      {open && step !== "paused" && (
        <section aria-label="Appointment options" className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { setScheduling(false); setPostponing(false); }}>{tx("Continue Pickup")}</Button>
            <Button size="sm" variant="outline" disabled={busy || locating} onClick={() => { setScheduling(true); setPostponing(false); }}>{tx("Reschedule Appointment")}</Button>
            {p.appointment && <Button size="sm" variant="outline" disabled={busy || locating} onClick={() => { setPostponing(true); setScheduling(false); }}>{tx("Postpone Appointment")}</Button>}
            {p.counterpartId && <Button size="sm" variant="outline" asChild><Link to="/messages/$userId" params={{ userId: p.counterpartId }} search={{ ctx: `order:${p.orderId}` }}>{tx(seller ? "Contact Buyer" : "Contact Seller")}</Link></Button>}
            {p.appointment && !timePassed && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "ready_early" } }), "The other person has been told you are ready to meet earlier.")}>{tx("I'm ready to meet earlier")}</Button>}
          </div>
          {p.appointment && !timePassed && <p className="text-xs text-muted-foreground">{tx("You can prepare your selfie and safety code now. Meet earlier only if you both agree; all arrival and safety checks still apply.")}</p>}
          {!p.appointment && p.postponedAt && <p className="text-xs">{tx("Appointment postponed. Your payment and transaction history are preserved. Agree on a new time below.")}</p>}
          {postponing && <div className="space-y-2 text-xs"><p>{tx("Postpone this appointment? Your paid order stays open. If either person has arrived, both must still confirm their safe departure.")}</p><Button size="sm" disabled={busy} onClick={async () => { const ok = await run(() => doStep({ data: { orderId: p.orderId, step: "postpone" } }), "Appointment postponed. Your paid order is preserved."); if (ok) setPostponing(false); }}>{tx("Confirm postponement")}</Button><Button size="sm" variant="ghost" onClick={() => setPostponing(false)}>{tx("Keep appointment")}</Button></div>}
          {scheduling && p.appointment && scheduleForm}
          {p.appointment && p.proposal && <div className="space-y-2 text-xs"><p>{tx("Proposed replacement")}: {when(p.proposal.startsAt)}. {tx("Your current appointment stays active until the new time is confirmed.")}</p>{p.proposal.proposedByMe ? <p>{tx("Waiting for the other person to answer.")}</p> : <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => run(() => answer({ data: { appointmentId: p.proposal!.id, accept: true, place: null } }), "Appointment confirmed.")}>{tx("Accept this time")}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => answer({ data: { appointmentId: p.proposal!.id, accept: false, place: null } }), "Replacement declined. Your current appointment stays active.")}>{tx("Keep current appointment")}</Button></div>}</div>}
        </section>
      )}
      {open && !p.appointment && !p.postponedAt && <p className="text-xs text-muted-foreground">{tx("Pick up by")} {when(p.deadlineAt)}.</p>}

      {open && step !== "paused" && (p.safetyCheck || checking) && (
        <div role="group" aria-label={tx("Safety check-in")} className="space-y-2 rounded-lg border border-gold/50 bg-gold/5 p-3">
          <p className="flex items-center gap-1 text-xs font-bold"><ShieldCheck className="h-4 w-4 text-gold" />{tx("Safety check-in")}</p>
          <p className="text-xs text-muted-foreground">{tx(p.safetyCheck?.source === "departure" ? "It looks like you left the meeting place. How are things going?" : "How is your pickup going?")} {tx("Not answering is never held against you.")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SAFETY_ANSWERS.map((a) => <Button key={a.value} size="sm" variant={a.value === "unsafe" ? "destructive" : "outline"} className="h-auto min-h-9 whitespace-normal py-2 text-left" disabled={busy} onClick={() => answerSafety(a.value)}>{tx(a.label)}</Button>)}
          </div>
          <p className="text-[11px] text-muted-foreground">{tx("PullBid Live does not watch pickups live. In an emergency, call 911.")}</p>
        </div>
      )}
      {step === "schedule" && scheduleForm}
      {step === "waiting_answer" && <p className="text-xs">{tx("You proposed")} {when(p.proposal?.startsAt)}. {tx("Waiting for the other person to answer.")}</p>}
      {step === "answer" && p.proposal && (
        <div className="space-y-2">
          <p className="text-xs">{tx("The other person proposed")} <span className="font-semibold">{when(p.proposal.startsAt)}</span>.</p>
          {counter ? scheduleForm : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => answer({ data: { appointmentId: p.proposal!.id, accept: true, place: null } }), "Appointment confirmed.")}>{tx("Accept this time")}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setCounter(true)}>{tx("Suggest another time")}</Button>
            </div>
          )}
        </div>
      )}
      {addressPanel}
      {step === "identity" && <p className="text-xs">{tx(BLOCKER_LABELS["identity"])}. {tx("The pickup continues as soon as both ID checks are complete.")}</p>}
      {step === "live_check" && <LiveCheck orderId={p.orderId} from={liveFrom} onVerified={onChanged} />}
      {step === "wait_live" && <p className="flex items-center gap-1 text-xs"><CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />{tx("Your safety selfie is saved. Waiting for {{who}} to take theirs — this screen updates by itself.", { who: otherName })}</p>}
      {step === "safety_code" && p.safeExit && <SafetyCodeSetup orderId={p.orderId} state={p.safeExit} onDone={onChanged} />}
      {step === "safe_exit" && p.safeExit && <SafeExitScreen orderId={p.orderId} title={p.title} status={p.safeExit.status} attemptsLeft={p.safeExit.attemptsLeft} onDone={onChanged} />}
      {(step === "arrive" || step === "wait_other") && (
        <div className="space-y-2">
          <p className="text-xs">{tx(step === "arrive" ? "When you're within 300 feet of the meeting place, record your arrival." : "You've arrived. Waiting for the other person.")}</p>
          {locationInfo && <p role="status" className="rounded-lg bg-muted/50 p-2 text-xs">{tx(locationInfo)}</p>}
          <p className="text-xs text-muted-foreground">{tx("An approximate location cannot prove arrival. If it stays inaccurate, retry outdoors with precise location on your phone; no manual location or safety bypass is allowed.")}</p>
          <div className="flex flex-wrap gap-2">
            {step === "arrive" && <Button size="sm" disabled={busy || locating} onClick={arrive}>{tx(locating ? "Checking location…" : "I've arrived")}</Button>}
            {!p.appointment?.coordinationExtended && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "cant_find" } }), "15 more minutes added, once.")}>{tx("Can't find each other")}</Button>}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "no_show" } }), "No-show reported. A person at PullBid Live reviews it.")}>{tx("Report a no-show")}</Button>
          </div>
          {canConfirmFound(p) && (
            <div data-testid="mutual-find" className="space-y-2 rounded-lg border border-border p-2">
              <p className="text-xs font-semibold">{tx("GPS not cooperating? Confirm you've met in person.")}</p>
              <p className="text-xs text-muted-foreground">{tx("Both of you must confirm separately. This records that you met, not a GPS-verified location, and never accepts the item or releases payment.")}</p>
              {p.progress?.myFound ? (
                <>
                  <p role="status" className="text-xs">{tx(seller ? "Waiting for the buyer to confirm." : "Waiting for the seller to confirm.")}</p>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => findMutual({ data: { orderId: p.orderId, confirm: false } }), "Confirmation withdrawn.")}>{tx("Withdraw my confirmation")}</Button>
                </>
              ) : (
                <>
                  {p.progress?.otherFound && <p role="status" className="text-xs">{tx(seller ? "The buyer says they've found you." : "The seller says they've found you.")}</p>}
                  <Button size="sm" disabled={busy} onClick={() => run(() => findMutual({ data: { orderId: p.orderId, confirm: true } }), p.progress?.otherFound ? "You've both confirmed. Next: the buyer inspects the item." : "Confirmation recorded. The other person has been told.")}>{tx(seller ? "I've Found the Buyer" : "I've Found the Seller")}</Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {step === "inspect" && p.progress?.metByMutualConfirmation && <p data-testid="met-mutual" className="text-xs text-muted-foreground">{tx("Meeting confirmed by both of you in person (not GPS-verified).")}</p>}
      {step === "inspect" && (seller ? <p className="text-xs">{tx("Let the buyer inspect the item. The handover code appears for them only after they press Accept Item.")}</p> : (
        <div className="space-y-2">
          <p className="text-xs">{tx("Inspect the item before accepting. Your one-time code appears only after you accept.")}</p>
          {rejecting ? (
            <div className="space-y-2">
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tx("Reason")}>
                {REJECTION_REASONS.map((r) => <option key={r.value} value={r.value}>{tx(r.label)}</option>)}
              </select>
              <Textarea value={statement} maxLength={2000} onChange={(e) => setStatement(e.target.value)} placeholder={tx("What is wrong with the item? (at least 10 characters)")} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="destructive" disabled={busy || statement.trim().length < 10} onClick={() => run(() => reject({ data: { orderId: p.orderId, reason, statement } }), "Item rejected. The order is paused for review.")}>{tx("Reject item")}</Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(false)}>{tx("Back")}</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "accept_item" } }), "Item accepted. Show your code to the seller.")}>{tx("Accept Item")}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>{tx("Reject Item")}</Button>
            </div>
          )}
        </div>
      ))}
      {step === "handover" && <PickupHandoffPanel info={handoffs[p.orderId]} paid onDone={onChanged} />}
      {(step === "complete" || step === "closed") && p.safeExit && ["confirmed", "recovered"].includes(p.safeExit.status) && <p className="text-xs text-primary"><ShieldCheck className="mr-1 inline h-3.5 w-3.5" />{tx("Your safe departure is confirmed.")} {tx(p.safeExit.otherConfirmed ? "The other person confirmed too." : "Waiting for the other person to confirm theirs.")}</p>}
      {step === "complete" && <p className="text-xs">{tx("Picked up")} {when(p.pickedUpAt)}. {tx("The seller's earnings become eligible for release four hours after the handover; existing payout rules still apply.")}</p>}
      {step === "closed" && <p className="text-xs text-muted-foreground">{tx("This pickup is closed.")}</p>}
      {step === "paused" && (
        <div className="space-y-2 rounded-lg border border-border p-2 text-xs">
          <p className="flex items-center gap-1 font-semibold"><ShieldAlert className="h-3.5 w-3.5 text-gold" />{tx("Paused while a person at PullBid Live reviews it. Payment stays on hold.")}</p>
          {p.openCase && <p>{tx(CASE_LABELS[p.openCase.kind])}{p.openCase.respondBy ? ` · ${tx("response due")} ${when(p.openCase.respondBy)}` : ""}</p>}
          {p.openCase?.againstMe && p.openCase.status === "awaiting_response" && !p.openCase.response && (
            <div className="space-y-2">
              <Textarea value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder={tx("Tell us what happened (at least 10 characters)")} />
              <Button size="sm" disabled={busy || reply.trim().length < 10} onClick={() => run(() => respond({ data: { caseId: p.openCase!.id, response: reply } }), "Response sent.")}>{tx("Send my response")}</Button>
            </div>
          )}
        </div>
      )}
      {open && step !== "paused" && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          {["arrive", "wait_other", "inspect", "handover", "paused"].includes(step) && p.safeExit?.status === "armed" && <MeetingEndedButton orderId={p.orderId} onDone={onChanged} />}
          {together && !p.safetyCheck && !checking && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setChecking(true)}>{tx("Safety check-in")}</Button>}
          <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => run(() => unsafe({ data: { orderId: p.orderId, note: null } }), "Reported. The pickup is paused and PullBid Live has been alerted. If you are in danger, call 911.")}>{tx("I feel unsafe")}</Button>
          {!p.extensionAgreedByMe && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "agree_extension" } }), "You agreed to extend to 14 days.")}>{tx(p.extensionAgreedByOther ? "Agree to extend to 14 days (they already agreed)" : "Agree to extend to 14 days")}</Button>}
        </div>
      )}
    </article>
  );
}

function Tick({ ok, label }: { ok: boolean; label: string }) {
  return <p className={`flex items-center gap-1 ${ok ? "text-foreground" : "text-muted-foreground"}`}>{ok ? <CheckCircle2 className="h-3 w-3 text-primary" /> : <Circle className="h-3 w-3" />}{tx(label)}</p>;
}
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, [on]);
  return now;
}
/** A datetime-local value in this device's time zone. */
function localInput(ms: number): string {
  const d = new Date(ms); const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Timing is coordination only, never a lock on preparation or late arrival. */
function countdown(p: PickupSummary, now: number): string {
  const startsAt = p.appointment?.startsAt ?? "";
  const fmt = (ms: number) => { const m = Math.max(1, Math.ceil(ms / 60_000)); return m >= 120 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
  const start = Date.parse(startsAt);
  if (now < start) return tx("Starts in {{t}}", { t: fmt(start - now) });
  return tx("Appointment time passed — pickup still active");
}
/** One plain line: who the pickup is waiting on right now. */
function waitingLine(step: string, seller: boolean, p: PickupSummary, other: string): string | null {
  switch (step) {
    case "identity": return "Waiting for ID checks to finish.";
    case "live_check": return p.progress?.otherLive ? `Next: your safety selfie. ${other} has finished theirs.` : "Next: your safety selfie for this appointment.";
    case "wait_live": return `Waiting for ${other} to take their safety selfie.`;
    case "safety_code": return p.safeExit && p.safeExit.status !== "awaiting_code" ? `Waiting for ${other} to create their safety code.` : "Next: create your private Safe Exit code.";
    case "arrive": return "Next: go to the meeting place and press I've arrived.";
    case "wait_other": return `You're checked in. Waiting for ${other} to arrive.`;
    case "inspect": return seller ? "Waiting for the buyer to inspect and accept the item." : "Next: inspect the item, then Accept or Reject it.";
    case "handover": return seller ? "Next: scan the buyer's QR code or type their 6-digit handover code." : "Next: show your handover QR code to the seller.";
    default: return null;
  }
}
