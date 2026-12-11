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
};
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
  liveness: "A live check by both people for this appointment",
  buyer_arrival: "The buyer's arrival at the meeting place",
  seller_arrival: "The seller's arrival at the meeting place",
  buyer_acceptance: "The buyer's inspection and Accept Item",
};
export const ADDRESS_REASONS: Record<string, string> = {
  closed: "This pickup is closed.", completed: "This pickup is complete, so the address is no longer shown.",
  paused: "This pickup is paused for review.", no_appointment: "Agree on an appointment first.",
  identity_required: "Both people need a completed ID check first.", liveness_required: "Both people need to pass the live check for this appointment first.",
  too_early: "The exact address appears 10 minutes before your appointment.", expired: "The appointment window has passed.",
};
export const ARRIVAL_REASONS: Record<string, string> = {
  inaccurate: "Your location isn't accurate enough yet (it must be within 30 metres). Move into the open and try again.",
  stale: "That location reading is too old. Try again.", too_far: "You're not within 300 feet of the meeting place yet.",
  too_early: "Check-in isn't open yet.", expired: "The appointment window has passed.",
};
export const CASE_LABELS: Record<PickupCase["kind"], string> = { no_show_buyer: "Buyer no-show report", no_show_seller: "Seller no-show report", rejection: "Item rejected at inspection", safety: "Safety report" };
export const DEBT_LABELS: Record<string, string> = { verification_fee: "Seller verification fee", no_show_penalty: "No-show penalty", commission: "Commission", processing: "Card processing", shipping_adjustment: "Shipping adjustment" };
export const WALLET_LABELS: Record<WalletEntry["kind"], string> = { credit: "Compensation received", reserve: "Held for a purchase", release: "Hold returned", redeem: "Spent", restore: "Restored after a refund" };
export const FUND_LABELS: Record<string, string> = { seller_verification_fee: "Seller verification fee", pickup_protection_fee: "Pickup protection fee", protection_fee_refund: "Protection fee refunded", reclassified_to_penalty: "Fee counted toward a penalty", provider_expense: "Identity provider bill", owner_withdrawal: "Owner withdrawal" };

export const money = (cents: number | null | undefined) => cents == null ? "—" : `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

/** The step a pickup is at, for the guided screen. Decided only from what the database reported. */
export type PickupStep = "closed" | "complete" | "paused" | "schedule" | "answer" | "waiting_answer" | "identity" | "live_check" | "arrive" | "wait_other" | "inspect" | "handover";
export function pickupStep(p: PickupSummary): PickupStep {
  if (p.cancelledAt) return "closed";
  if (p.pickedUpAt) return "complete";
  if (p.holdReason || p.blockers.includes("on_hold") || p.blockers.includes("dispute_open")) return "paused";
  if (p.blockers.includes("not_paid") || p.blockers.includes("not_protected")) return "closed";
  if (!p.appointment) return p.proposal ? (p.proposal.proposedByMe ? "waiting_answer" : "answer") : "schedule";
  if (p.blockers.includes("identity")) return "identity";
  if (p.blockers.includes("liveness")) return "live_check";
  const mine = p.role === "buyer" ? "buyer_arrival" : "seller_arrival";
  if (p.blockers.includes(mine)) return "arrive";
  if (p.blockers.includes(p.role === "buyer" ? "seller_arrival" : "buyer_arrival")) return "wait_other";
  if (!p.acceptedAt || !p.codeExpiresAt || Date.parse(p.codeExpiresAt) <= Date.now()) return "inspect";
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
