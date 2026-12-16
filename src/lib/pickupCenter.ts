import type { SafeExitState } from "./safeExit";

/** Local Pickup Center, Compensation Wallet, seller debt and Owner/Admin protection views: shapes and wording shared by server and screens. */
export type ProgrammeState = { installed: boolean; enabled: boolean };

export type PickupAppointment = { id: string; startsAt: string; status: "proposed" | "confirmed" | "completed"; proposedByMe: boolean; coordinationExtended: boolean };
export type PickupCase = { id: string; kind: "no_show_buyer" | "no_show_seller" | "rejection" | "safety"; status: string; respondBy: string | null; againstMe: boolean; reportedByMe: boolean; response: string | null; createdAt: string };
export type PickupSummary = {
  orderId: string; title: string; role: "buyer" | "seller";
  merchandiseCents: number; protectionFeeCents: number;
  deadlineAt: string; maxDeadlineAt: string; extensionAgreedByMe: boolean; extensionAgreedByOther: boolean;
  holdReason: "safety" | "rejection" | "no_show" | null; cancelledAt: string | null;
  acceptedAt: string | null; pickedUpAt: string | null; codeExpiresAt: string | null;
  appointment: PickupAppointment | null; proposal: PickupAppointment | null;
  /** What still stops the handover, as the database reports it. Empty for finished or closed pickups. */
  blockers: string[];
  openCase: PickupCase | null;
  /** A safety check-in waiting for this person's answer (asked by the server 10, 20 and 30 minutes after both arrived, or after leaving the area). */
  safetyCheck?: { askedAt: string; source: "timed" | "departure" } | null;
  /** This person's PullBid Safe Exit state for the current appointment (never includes any code). */
  safeExit?: SafeExitState | null;
  /** The other person's public username, when they have one. */
  counterpart?: string | null;
  counterpartId?: string | null;
  postponedAt?: string | null;
  /** The confirmed appointment's windows, from the database settings (server clock at read time). */
  timing?: AppointmentTiming | null;
  /** Each person's own progress for the confirmed appointment, so a finished step never shows as still to do. */
  progress?: PickupProgress | null;
  /** The seller's choice for the meeting address of the confirmed appointment. The address itself is never part of this. */
  addressMode?: AddressMode | null;
};
export type AddressMode = "automatic" | "released" | "disabled";
export type AppointmentTiming = { checkInOpensAt: string; addressOpensAt: string; codesOpenAt: string; closesAt: string };
export type PickupProgress = { myLive: boolean; otherLive: boolean; myArrived: boolean; otherArrived: boolean; myFound?: boolean; otherFound?: boolean; metByMutualConfirmation?: boolean };
export type MutualFindResult = { ok: true; state: "none" | "waiting" | "met" } | { ok: false; unavailable: boolean; error: string };
/** Why "I've found them" was refused, in the member's words. */
export const MUTUAL_FIND_REASONS: Record<string, string> = {
  closed: "This pickup is already closed.",
  paused: "This pickup is paused for review.",
  no_appointment: "There's no confirmed appointment for this pickup.",
  safety_required: "Both people need their ID check, safety selfie and Safe Exit code before confirming you've met.",
  location_conflict: "A recent precise location reading puts one of you far from the meeting place. Try the GPS arrival check again.",
};
/** Mutual confirmation is offered only once every safety step before arrival is done. */
export function canConfirmFound(p: { blockers: string[]; appointment: unknown; safeExit?: { status: string; otherCodeSet?: boolean } | null }): boolean {
  if (!p.appointment) return false;
  if (["identity", "liveness", "on_hold", "dispute_open", "not_paid", "not_protected"].some((b) => p.blockers.includes(b))) return false;
  if (!p.safeExit || p.safeExit.status === "awaiting_code" || !p.safeExit.otherCodeSet) return false;
  return p.blockers.includes("buyer_arrival") || p.blockers.includes("seller_arrival");
}
export type ActionResult = { ok: true } | { ok: false; unavailable: boolean; error: string };
export type AddressResult =
  | { ok: true; available: true; address: string | null; latitude: number | null; longitude: number | null; startsAt: string }
  | { ok: true; available: false; reason: string }
  | { ok: false; unavailable: boolean; error: string };
export type CheckInResult = { ok: true; arrived: boolean; reason: string | null; distanceFt: number | null } | { ok: false; unavailable: boolean; error: string };

export type WalletEntry = { id: number; kind: "credit" | "reserve" | "release" | "redeem" | "restore"; availableCents: number; reservedCents: number; sourceType: string; sourceId: string | null; createdAt: string };
export type WalletView = { state: ProgrammeState; availableCents: number; reservedCents: number; creditedCents: number; redeemedCents: number; restoredCents: number; autoApply: boolean; entries: WalletEntry[] };

export type SellerDebtRow = { id: string; kind: string; amountCents: number; recoveredCents: number; note: string | null; orderId: string | null; createdAt: string };
export type SellerDebtRecovery = { id: number; debtId: string; amountCents: number; sourceOrderId: string | null; createdAt: string };
/** The one-time seller verification fee: the rule, the seller's shipped-sales progress, and whether it was recorded and recovered. */
export type SellerFeeStatus = { feeCents: number; thresholdCents: number; qualifyingCents: number; assessed: boolean; assessedAt: string | null; recoveredCents: number };
export type SellerDebtView = { fee: SellerFeeStatus | null; state: ProgrammeState; owedCents: number; assessedCents: number; recoveredCents: number; withdrawalsLocked: boolean; debts: SellerDebtRow[]; recoveries: SellerDebtRecovery[] };

export type StaffCase = { id: string; orderId: string; title: string; kind: PickupCase["kind"]; status: string; reportedBy: string; against: string | null; reason: string | null; statement: string | null; response: string | null; respondBy: string | null; decidedAt: string | null; decisionReason: string | null; createdAt: string };
export type StaffPenalty = { id: string; orderId: string; responsible: "buyer" | "seller"; responsibleId: string; affectedId: string; merchandiseCents: number; penaltyCents: number; feeOffsetCents: number; refundMerchandiseCents: number; collectedCents: number; compensatedCents: number; revenueCents: number; createdAt: string };
export type StaffHold = { orderId: string; title: string; reason: string; heldAt: string | null; merchandiseCents: number };
export type StaffStrike = { id: string; userId: string; reason: string; voided: boolean; createdAt: string };
export type StaffSuspension = { userId: string; suspendedAt: string; strikeCount: number; reviewedAt: string | null; liftedAt: string | null; reviewNote: string | null };
export type StaffAppointment = { id: string; orderId: string; startsAt: string; status: string; title: string; buyerId: string | null; sellerId: string | null };
export type StaffEvent = { id: number; orderId: string; userId: string | null; kind: string; distanceFt: number | null; createdAt: string };
export type StaffOverview = { state: ProgrammeState; cases: StaffCase[]; penalties: StaffPenalty[]; holds: StaffHold[]; strikes: StaffStrike[]; suspensions: StaffSuspension[]; appointments: StaffAppointment[]; events: StaffEvent[] };

export type FundEntry = { id: number; kind: string; amountCents: number; orderId: string | null; userId: string | null; note: string | null; createdAt: string };
export type OwnerFinanceView = {
  state: ProgrammeState;
  fund: Record<string, number>; fundEntries: FundEntry[];
  totals: Record<string, number>; debtByKind: Record<string, { assessedCents: number; recoveredCents: number }>;
  settings: Record<string, number | boolean | string | null>;
  settingsHistory: { id: number; reason: string; createdAt: string; changed: string[] }[];
};

export const BLOCKER_LABELS: Record<string, string> = {
  not_protected: "This order is not part of protected Local Pickup",
  not_paid: "The order is not paid or was refunded",
  on_hold: "Paused while PullBid Live reviews a report",
  dispute_open: "A dispute is open on this order",
  identity: "Both people need a completed ID check",
  appointment: "A confirmed appointment",
  liveness: "A safety selfie by both people for this appointment",
  buyer_arrival: "The buyer's arrival at the meeting place",
  seller_arrival: "The seller's arrival at the meeting place",
  buyer_acceptance: "The buyer's inspection and Accept Item",
};
export const ADDRESS_REASONS: Record<string, string> = {
  closed: "This pickup is closed.", completed: "This pickup is complete, so the address is no longer shown.",
  paused: "This pickup is paused for review.", no_appointment: "Agree on an appointment first.",
  identity_required: "Both people need a completed ID check first.", liveness_required: "The safety selfie for this appointment is needed first.",
  too_early: "The exact address appears 10 minutes before your appointment, unless the seller releases it earlier.",
  seller_disabled: "The seller has turned off access to the meeting address.", expired: "The appointment window has passed.",
};
export const ARRIVAL_REASONS: Record<string, string> = {
  inaccurate: "Your location is not accurate enough yet. Move outdoors, enable precise location, and try again.",
  uncertain: "Your location uncertainty extends beyond 300 feet. Move closer or use a phone with precise location, then try again. An approximate reading cannot confirm arrival.",
  safety_required: "Both people need verified identities, a safety selfie and a private safety code before arrival.",
  paused: "This pickup is paused for review.",
  closed: "This pickup is closed.",
  no_appointment: "Agree on an appointment first.",
  stale: "That location reading is too old. Try again.", too_far: "You're not within 300 feet of the meeting place yet.",
  too_early: "Check-in isn't open yet.", expired: "The appointment window has passed.",
  window_closed: "The arrival window for this appointment has closed. Agree on a new time.",
};
export const CASE_LABELS: Record<PickupCase["kind"], string> = { no_show_buyer: "Buyer no-show report", no_show_seller: "Seller no-show report", rejection: "Item rejected at inspection", safety: "Safety report" };
export const DEBT_LABELS: Record<string, string> = { verification_fee: "Seller verification fee", no_show_penalty: "No-show penalty", commission: "Commission", processing: "Card processing", shipping_adjustment: "Shipping adjustment" };
export const WALLET_LABELS: Record<WalletEntry["kind"], string> = { credit: "Compensation received", reserve: "Held for a purchase", release: "Hold returned", redeem: "Spent", restore: "Restored after a refund" };
export const FUND_LABELS: Record<string, string> = { seller_verification_fee: "Seller verification fee", pickup_protection_fee: "Pickup protection fee", protection_fee_refund: "Protection fee refunded", reclassified_to_penalty: "Fee counted toward a penalty", provider_expense: "Identity provider bill", owner_withdrawal: "Owner withdrawal" };

export const money = (cents: number | null | undefined) => cents == null ? "—" : `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

/** The step a pickup is at, for the guided screen. Decided only from what the database reported. */
export type PickupStep = "closed" | "complete" | "paused" | "schedule" | "answer" | "waiting_answer" | "expired" | "identity" | "live_check" | "wait_live" | "safety_code" | "arrive" | "wait_other" | "inspect" | "handover" | "safe_exit";

/** The scheduled time is coordination only, never an appointment expiration. */
export function appointmentTimePassed(p: PickupSummary, now = Date.now()): boolean {
  return !!p.appointment && now > Date.parse(p.appointment.startsAt);
}
/** Last moment a new appointment may start (the 14-day date only once both people agreed to extend). */
export function effectiveDeadline(p: PickupSummary): string {
  return p.extensionAgreedByMe && p.extensionAgreedByOther ? p.maxDeadlineAt : p.deadlineAt;
}

export function pickupStep(p: PickupSummary, now = Date.now()): PickupStep {
  // A due safe-departure check comes first, even when the sale was cancelled, rejected or completed.
  if (p.safeExit && (p.safeExit.status === "due" || p.safeExit.status === "locked")) return "safe_exit";
  if (p.cancelledAt) return "closed";
  if (p.pickedUpAt) return "complete";
  if (p.holdReason || p.blockers.includes("on_hold") || p.blockers.includes("dispute_open")) return "paused";
  if (p.blockers.includes("not_paid") || p.blockers.includes("not_protected")) return "closed";
  const proposalStep = p.proposal ? (p.proposal.proposedByMe ? "waiting_answer" : "answer") : null;
  if (!p.appointment) return proposalStep ?? "schedule";
  if (p.blockers.includes("identity")) return "identity";
  if (p.blockers.includes("liveness")) return p.progress?.myLive ? "wait_live" : "live_check";
  if (p.safeExit && (p.safeExit.status === "awaiting_code" || !p.safeExit.otherCodeSet) && p.blockers.some((b) => b === "buyer_arrival" || b === "seller_arrival")) return "safety_code";
  const mine = p.role === "buyer" ? "buyer_arrival" : "seller_arrival";
  if (p.blockers.includes(mine)) return "arrive";
  if (p.blockers.includes(p.role === "buyer" ? "seller_arrival" : "buyer_arrival")) return "wait_other";
  if (!p.acceptedAt || !p.codeExpiresAt || Date.parse(p.codeExpiresAt) <= now) return "inspect";
  return "handover";
}

/** The six safety check-in answers, in the Owner's wording (the database accepts exactly these values). */
export type SafetyAnswer = "okay" | "ready" | "cant_find" | "more_time" | "merchandise_problem" | "unsafe";
export const SAFETY_ANSWERS: { value: SafetyAnswer; label: string }[] = [
  { value: "okay", label: "Everything Is Okay" },
  { value: "ready", label: "Ready to Complete Transaction" },
  { value: "cant_find", label: "Can't Find Each Other" },
  { value: "more_time", label: "Need More Time" },
  { value: "merchandise_problem", label: "Problem With Merchandise" },
  { value: "unsafe", label: "I Feel Unsafe / Need Assistance" },
];
export type SafetyAnswerResult = { ok: true; next: "none" | "handover" | "inspection" | "coordination" | "emergency"; extended: boolean | null } | { ok: false; unavailable: boolean; error: string };
/** What the member is told after answering. Never promises monitoring or an emergency response. */
export function safetyAnswerMessage(answer: SafetyAnswer, role: "buyer" | "seller", extended: boolean | null): string {
  switch (answer) {
    case "okay": return "Thanks — recorded.";
    case "ready": return role === "buyer" ? "Recorded. Inspect the item, then press Accept Item to get your code." : "Recorded. The buyer's code appears after they press Accept Item.";
    case "cant_find": return extended ? "15 more minutes added, once. The other person has been told you're there." : "Recorded. The one 15-minute extension for this appointment was already used.";
    case "more_time": return "Recorded. The other person has been told you need a little more time.";
    case "merchandise_problem": return role === "buyer" ? "Recorded. If you don't want the item, use Reject Item and describe what's wrong. Don't accept an item you're unhappy with." : "Recorded. If you can't agree, the buyer can reject the item and a person at PullBid Live reviews it.";
    case "unsafe": return "The pickup is paused, payment stays on hold and PullBid Live has been alerted. Move somewhere safe. If you are in danger, call 911.";
  }
}

/** Reasons a buyer may reject an item at inspection (the database accepts exactly these). */
export const REJECTION_REASONS: { value: string; label: string }[] = [
  { value: "not_as_described", label: "Not as described" },
  { value: "incorrect_condition", label: "Incorrect condition" },
  { value: "undisclosed_damage", label: "Undisclosed damage" },
  { value: "wrong_item", label: "Wrong item" },
  { value: "suspected_counterfeit", label: "Suspected counterfeit" },
  { value: "missing_parts", label: "Missing parts" },
  { value: "incorrect_specifications", label: "Incorrect specifications" },
  { value: "nonfunctional", label: "Nonfunctional" },
  { value: "safety_concerns", label: "Safety concerns" },
  { value: "changed_mind", label: "Changed mind" },
  { value: "other", label: "Other" },
];
