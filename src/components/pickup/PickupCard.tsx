import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Circle, MapPin, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PickupHandoffPanel, usePickupHandoffs } from "@/components/PickupHandoffPanel";
import { answerAppointmentFn, meetingAddressFn, pickupLocationFn, pickupStepFn, proposeAppointmentFn, rejectItemFn, reportUnsafeFn, respondCaseFn, safetyAnswerFn } from "@/lib/pickupCenter.functions";
import { ADDRESS_REASONS, ARRIVAL_REASONS, BLOCKER_LABELS, CASE_LABELS, REJECTION_REASONS, SAFETY_ANSWERS, money, pickupStep, safetyAnswerMessage, type PickupSummary, type SafetyAnswer } from "@/lib/pickupCenter";
import { useRun, when } from "./PickupKit";

function readPosition(): Promise<{ latitude: number; longitude: number; accuracyM: number; readingAt: string }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) { reject(new Error("unsupported")); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: p.coords.accuracy, readingAt: new Date(p.timestamp).toISOString() }),
      () => reject(new Error("denied")), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
const LOCATION_HELP = "We couldn't read your location. Allow location for PullBid Live in your browser or phone settings, then try again.";

const STEPS: { label: string; blockers: string[] }[] = [
  { label: "Appointment", blockers: ["appointment"] }, { label: "ID check", blockers: ["identity"] }, { label: "Live check", blockers: ["liveness"] },
  { label: "Both arrive", blockers: ["buyer_arrival", "seller_arrival"] }, { label: "Buyer inspects", blockers: ["buyer_acceptance"] }, { label: "Handover code", blockers: [] },
];

/** One pickup, shown as the single next thing this person has to do. Every button asks the server; nothing is decided here. */
export function PickupCard({ p, onChanged }: { p: PickupSummary; onChanged: () => void }) {
  const step = pickupStep(p);
  const { busy, run } = useRun(onChanged);
  const propose = useServerFn(proposeAppointmentFn), answer = useServerFn(answerAppointmentFn), doStep = useServerFn(pickupStepFn);
  const address = useServerFn(meetingAddressFn), locate = useServerFn(pickupLocationFn), reject = useServerFn(rejectItemFn);
  const unsafe = useServerFn(reportUnsafeFn), respond = useServerFn(respondCaseFn), checkIn = useServerFn(safetyAnswerFn);
  const [checking, setChecking] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(REJECTION_REASONS[0]?.value ?? "other");
  const [statement, setStatement] = useState("");
  const [reply, setReply] = useState("");
  const [counter, setCounter] = useState(false);
  const handoffs = usePickupHandoffs(step === "handover" || step === "complete" ? [p.orderId] : []);
  const open = !["closed", "complete"].includes(step);
  const seller = p.role === "seller";

  async function showAddress() {
    const r = await address({ data: { orderId: p.orderId } });
    if (!r.ok) { toast.error(r.error); return; }
    setShown(r.available ? (r.address ?? "The seller set a map point without a written address.") : (ADDRESS_REASONS[r.reason] ?? "The address isn't available right now."));
  }
  async function arrive() {
    let reading;
    try { reading = await readPosition(); } catch { toast.error(LOCATION_HELP); return; }
    await run(async () => {
      const r = await locate({ data: { orderId: p.orderId, reading, arriving: true } });
      if (!r.ok) return r;
      return r.arrived ? { ok: true } : { ok: false, error: ARRIVAL_REASONS[r.reason ?? ""] ?? "You're not at the meeting place yet." };
    }, "Arrival recorded.");
  }
  async function answerSafety(value: SafetyAnswer) {
    setChecking(false);
    let message = "";
    const ok = await run(async () => {
      const r = await checkIn({ data: { orderId: p.orderId, answer: value, note: null } });
      if (r.ok) message = safetyAnswerMessage(value, p.role, r.extended);
      return r;
    });
    if (ok && message) (value === "unsafe" ? toast.warning : toast.success)(message, { duration: value === "unsafe" ? 20000 : 6000 });
  }
  const together = ["inspect", "handover"].includes(step);
  const scheduleForm = (
    <div className="space-y-2">
      <label className="block text-xs font-semibold">Date and time
        <Input type="datetime-local" className="mt-1" value={startsAt} max={p.maxDeadlineAt.slice(0, 16)} onChange={(e) => setStartsAt(e.target.value)} />
      </label>
      {seller && <p className="text-xs text-muted-foreground">The meeting place is the pickup place fixed when this order was paid. It stays private until 10 minutes before the appointment.</p>}
      <Button size="sm" disabled={busy || !startsAt}
        onClick={() => run(() => propose({ data: { orderId: p.orderId, startsAt: new Date(startsAt).toISOString(), place: null } }), "Time proposed.")}>Propose this time</Button>
    </div>
  );

  return (
    <article className="pb-panel min-w-0 space-y-3 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold">{p.title}</h3>
          <p className="text-xs text-muted-foreground">{seller ? "You are selling" : "You are buying"} · {money(p.merchandiseCents)}{!seller && p.protectionFeeCents > 0 ? ` · protection fee ${money(p.protectionFeeCents)}` : ""}</p>
        </div>
        <span className="pb-chip shrink-0 text-[10px] font-bold uppercase">{step === "complete" ? "Picked up" : step === "closed" ? "Closed" : step === "paused" ? "Paused" : "In progress"}</span>
      </div>
      {open && (
        <ol className="grid grid-cols-2 gap-1 text-[11px] sm:grid-cols-3">
          {STEPS.map((s, i) => {
            const done = i === 5 ? false : !s.blockers.some((b) => p.blockers.includes(b)) && !(i > 0 && !p.appointment);
            return <li key={s.label} className={`flex items-center gap-1 ${done ? "text-foreground" : "text-muted-foreground"}`}>{done ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> : <Circle className="h-3.5 w-3.5" />}{s.label}</li>;
          })}
        </ol>
      )}
      {p.appointment && open && <p className="text-xs"><span className="font-semibold">Appointment:</span> {when(p.appointment.startsAt)}</p>}
      {open && !p.appointment && <p className="text-xs text-muted-foreground">Pick up by {when(p.deadlineAt)}.</p>}

      {open && step !== "paused" && (p.safetyCheck || checking) && (
        <div role="group" aria-label="Safety check-in" className="space-y-2 rounded-lg border border-gold/50 bg-gold/5 p-3">
          <p className="flex items-center gap-1 text-xs font-bold"><ShieldCheck className="h-4 w-4 text-gold" />Safety check-in</p>
          <p className="text-xs text-muted-foreground">{p.safetyCheck?.source === "departure" ? "It looks like you left the meeting place. How are things going?" : "How is your pickup going?"} Not answering is never held against you.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SAFETY_ANSWERS.map((a) => <Button key={a.value} size="sm" variant={a.value === "unsafe" ? "destructive" : "outline"} className="h-auto min-h-9 whitespace-normal py-2 text-left" disabled={busy} onClick={() => answerSafety(a.value)}>{a.label}</Button>)}
          </div>
          <p className="text-[11px] text-muted-foreground">PullBid Live does not watch pickups live. In an emergency, call 911.</p>
        </div>
      )}
      {step === "schedule" && scheduleForm}
      {step === "waiting_answer" && <p className="text-xs">You proposed {when(p.proposal?.startsAt)}. Waiting for the other person to answer.</p>}
      {step === "answer" && p.proposal && (
        <div className="space-y-2">
          <p className="text-xs">The other person proposed <span className="font-semibold">{when(p.proposal.startsAt)}</span>.</p>
          {counter ? scheduleForm : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => answer({ data: { appointmentId: p.proposal!.id, accept: true, place: null } }), "Appointment confirmed.")}>Accept this time</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setCounter(true)}>Suggest another time</Button>
            </div>
          )}
        </div>
      )}
      {step === "identity" && <p className="text-xs">{BLOCKER_LABELS["identity"]}. The pickup continues as soon as both ID checks are complete.</p>}
      {step === "live_check" && <p className="text-xs">Both people must pass a live check for this appointment before the address is shown. The live check isn't connected yet, so this pickup can't continue past this point.</p>}
      {(step === "arrive" || step === "wait_other") && (
        <div className="space-y-2">
          <p className="text-xs">{step === "arrive" ? "When you're within 300 feet of the meeting place, record your arrival." : "You've arrived. Waiting for the other person."}</p>
          {shown && <p className="rounded-lg bg-muted/50 p-2 text-xs font-semibold">{shown}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={showAddress}><MapPin className="mr-1 h-3.5 w-3.5" />Show meeting address</Button>
            {step === "arrive" && <Button size="sm" disabled={busy} onClick={arrive}>I've arrived</Button>}
            {!p.appointment?.coordinationExtended && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "cant_find" } }), "15 more minutes added, once.")}>Can't find each other</Button>}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "no_show" } }), "No-show reported. A person at PullBid Live reviews it.")}>Report a no-show</Button>
          </div>
        </div>
      )}
      {step === "inspect" && (seller ? <p className="text-xs">Let the buyer inspect the item. The handover code appears for them only after they press Accept Item.</p> : (
        <div className="space-y-2">
          <p className="text-xs">Inspect the item before accepting. Your one-time code appears only after you accept.</p>
          {rejecting ? (
            <div className="space-y-2">
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
                {REJECTION_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
              <Textarea value={statement} maxLength={2000} onChange={(e) => setStatement(e.target.value)} placeholder="What is wrong with the item? (at least 10 characters)" />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="destructive" disabled={busy || statement.trim().length < 10} onClick={() => run(() => reject({ data: { orderId: p.orderId, reason, statement } }), "Item rejected. The order is paused for review.")}>Reject item</Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(false)}>Back</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "accept_item" } }), "Item accepted. Show your code to the seller.")}>Accept Item</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>Reject Item</Button>
            </div>
          )}
        </div>
      ))}
      {step === "handover" && <PickupHandoffPanel info={handoffs[p.orderId]} paid onDone={onChanged} />}
      {step === "complete" && <p className="text-xs">Picked up {when(p.pickedUpAt)}. The seller's earnings become eligible for release four hours after the handover; existing payout rules still apply.</p>}
      {step === "closed" && <p className="text-xs text-muted-foreground">This pickup is closed.</p>}
      {step === "paused" && (
        <div className="space-y-2 rounded-lg border border-border p-2 text-xs">
          <p className="flex items-center gap-1 font-semibold"><ShieldAlert className="h-3.5 w-3.5 text-gold" />Paused while a person at PullBid Live reviews it. Payment stays on hold.</p>
          {p.openCase && <p>{CASE_LABELS[p.openCase.kind]}{p.openCase.respondBy ? ` · response due ${when(p.openCase.respondBy)}` : ""}</p>}
          {p.openCase?.againstMe && p.openCase.status === "awaiting_response" && !p.openCase.response && (
            <div className="space-y-2">
              <Textarea value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder="Tell us what happened (at least 10 characters)" />
              <Button size="sm" disabled={busy || reply.trim().length < 10} onClick={() => run(() => respond({ data: { caseId: p.openCase!.id, response: reply } }), "Response sent.")}>Send my response</Button>
            </div>
          )}
        </div>
      )}
      {open && step !== "paused" && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
          {together && !p.safetyCheck && !checking && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setChecking(true)}>Safety check-in</Button>}
          <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => run(() => unsafe({ data: { orderId: p.orderId, note: null } }), "Reported. The pickup is paused and PullBid Live has been alerted. If you are in danger, call 911.")}>I feel unsafe</Button>
          {!p.extensionAgreedByMe && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => doStep({ data: { orderId: p.orderId, step: "agree_extension" } }), "You agreed to extend to 14 days.")}>{p.extensionAgreedByOther ? "Agree to extend to 14 days (they already agreed)" : "Agree to extend to 14 days"}</Button>}
        </div>
      )}
    </article>
  );
}
