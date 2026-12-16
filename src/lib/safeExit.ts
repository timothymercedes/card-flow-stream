/** PullBid Safe Exit: shapes shared by server and screens. Codes never travel back from the server. */
export type SafeExitStatus = "awaiting_code" | "armed" | "due" | "confirmed" | "locked" | "recovered" | "void";
export type SafeExitState = {
  appointmentId: string; startsAt: string; windowOpen: boolean; status: SafeExitStatus; attemptsLeft: number;
  meetingEndedAt: string | null; otherCodeSet: boolean; otherConfirmed: boolean;
};
export type SafeExitDue = { orderId: string; role: "buyer" | "seller"; status: "due" | "locked"; attemptsLeft: number; meetingEndedAt: string; title: string };
export type ConfirmResult = { ok: true; confirmed: boolean; locked: boolean; attemptsLeft: number } | { ok: false; error: string };
export type SafetyIncident = {
  id: string; orderId: string; appointmentId: string; userId: string; who: string; role: "buyer" | "seller" | null; kind: string; status: string;
  assignedTo: string | null; note: string | null; createdAt: string; acknowledgedAt: string | null; resolvedAt: string | null; resolution: string | null;
  contact: { email: string | null; phone: string | null };
  log: { id: number; actor: string | null; action: string; note: string | null; createdAt: string }[];
};
export type SafetyRow = { orderId: string; appointmentId: string; who: string; role: string; status: SafeExitStatus; attemptsLeft: number; meetingEndedAt: string | null; startsAt: string | null };
export type SafetyCenter = { incidents: SafetyIncident[]; rows: SafetyRow[] };

export const INCIDENT_LABELS: Record<string, string> = {
  overdue: "Safe departure overdue (15 min)", failed_attempts: "Three incorrect code attempts", unsafe: "Reported feeling unsafe", recovery_request: "Asked for secure recovery",
};
/** A personal safety code the server would refuse for being predictable; checked again on the server. */
export function safetyCodeProblem(code: string): string | null {
  if (!/^\d{6}$/.test(code)) return "The safety code must be exactly 6 digits.";
  if (/^(\d)\1{5}$/.test(code) || ["123456", "654321", "012345", "543210"].includes(code)) return "Choose a less predictable safety code.";
  return null;
}
export function attemptsMessage(left: number): string {
  if (left <= 0) return "No attempts left. A PullBid Live staff member has been alerted. Use Contact Support or secure recovery below.";
  return left === 1 ? "Incorrect code. 1 attempt remaining." : `Incorrect code. ${left} attempts remaining.`;
}
