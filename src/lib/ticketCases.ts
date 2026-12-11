// Support ticket case rules shared by the case screen and the server step (pure, client-safe).
// Assignment, escalation and internal notes are kept in the administration history, one entry per step, so the
// case's activity timeline is the record itself and nothing about a ticket is ever overwritten.
export type TicketCase = { id: string; user_id: string; reported_user_id: string | null; status: string; priority: string; created_at: string };
export type TicketLog = { id: string; admin_id: string; action: string; reason: string | null; after_state: { assignee?: string; status?: string } | null; created_at: string };
export type TicketMessage = { id: string; sender_id: string; is_staff: boolean; body: string; created_at: string };
export type TicketAction = "assign_me" | "release" | "escalate" | "resolve" | "close" | "reopen" | "note";

export const TICKET_ACTIONS: readonly TicketAction[] = ["assign_me", "release", "escalate", "resolve", "close", "reopen", "note"];
export const TICKET_LOG_ACTION: Record<TicketAction, string> = { assign_me: "ticket_assigned", release: "ticket_released", escalate: "ticket_escalated", resolve: "ticket_resolved", close: "ticket_closed", reopen: "ticket_reopened", note: "ticket_note" };
export const TICKET_OPEN_STATUSES = ["open", "pending"] as const;
/** Steps that decide or raise a case need a written reason. */
export const TICKET_REASON_REQUIRED: readonly TicketAction[] = ["escalate", "resolve", "close", "reopen"];
export const MIN_TICKET_REASON = 10;
export const ticketNumber = (id: string) => `T-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
const isOpen = (status: string) => (TICKET_OPEN_STATUSES as readonly string[]).includes(status);

export type TicketState = { assigneeId: string | null; assignedAt: string | null; escalated: boolean };
/** Who holds the case and whether it is escalated, read from its history in order. */
export function ticketState(log: readonly TicketLog[]): TicketState {
  const state: TicketState = { assigneeId: null, assignedAt: null, escalated: false };
  for (const e of [...log].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (e.action === "ticket_assigned") { state.assigneeId = typeof e.after_state?.assignee === "string" ? e.after_state.assignee : e.admin_id; state.assignedAt = e.created_at; }
    else if (e.action === "ticket_released") { state.assigneeId = null; state.assignedAt = null; }
    else if (e.action === "ticket_escalated") state.escalated = true;
    else if (e.action === "ticket_resolved" || e.action === "ticket_closed") state.escalated = false;
  }
  return state;
}

export type TicketStage = "new" | "assigned" | "under_review" | "waiting_member" | "escalated" | "resolved" | "closed";
export const TICKET_STAGE_LABEL: Record<TicketStage, string> = { new: "New", assigned: "Assigned", under_review: "Under review", waiting_member: "Waiting for response", escalated: "Escalated", resolved: "Resolved", closed: "Closed" };
/** The stage shown for a ticket, from its status, its holder and who wrote last. */
export function ticketStage(ticket: Pick<TicketCase, "status">, state: TicketState, messages: readonly Pick<TicketMessage, "is_staff">[]): TicketStage {
  if (ticket.status === "closed") return "closed";
  if (ticket.status === "resolved") return "resolved";
  if (state.escalated) return "escalated";
  const last = messages[messages.length - 1];
  if (last?.is_staff) return "waiting_member";
  if (messages.some((m) => m.is_staff)) return "under_review";
  return state.assigneeId ? "assigned" : "new";
}

/** Seconds the member has been waiting for staff: since their last message (or the ticket's start) while it is open and unanswered. */
export function memberWaitingSeconds(ticket: Pick<TicketCase, "status" | "created_at">, messages: readonly Pick<TicketMessage, "is_staff" | "created_at">[], now: number): number | null {
  if (!isOpen(ticket.status)) return null;
  const last = messages[messages.length - 1];
  if (last?.is_staff) return null;
  return Math.max(0, Math.round((now - Date.parse(last?.created_at ?? ticket.created_at)) / 1000));
}

/** Why a staff member may not take this step on a ticket, or null when they may. The server applies the same rule. */
export function ticketActionProblem(actor: { id: string; roles: readonly string[] }, ticket: TicketCase, state: TicketState, action: TicketAction, note?: string | null): string | null {
  if (actor.id === ticket.user_id || actor.id === ticket.reported_user_id) return "You are part of this case, so another staff member must handle it.";
  const senior = actor.roles.includes("owner") || actor.roles.includes("admin");
  const heldByOther = !!state.assigneeId && state.assigneeId !== actor.id;
  const text = (note ?? "").trim();
  if (TICKET_REASON_REQUIRED.includes(action) && text.length < MIN_TICKET_REASON) return `Write the reason (at least ${MIN_TICKET_REASON} characters).`;
  switch (action) {
    case "note": return text.length < 3 ? "Write the note." : null;
    case "assign_me":
      if (!isOpen(ticket.status)) return "This case has already been decided.";
      if (state.assigneeId === actor.id) return "This case is already assigned to you.";
      return heldByOther && !senior ? "This case is assigned to another staff member. An Administrator or the Owner can reassign it." : null;
    case "release":
      if (!state.assigneeId) return "This case is not assigned.";
      return heldByOther && !senior ? "Only the assigned staff member, an Administrator or the Owner can release this case." : null;
    case "escalate":
      if (!isOpen(ticket.status)) return "This case has already been decided.";
      return state.escalated ? "This case is already escalated." : null;
    case "resolve":
      if (!isOpen(ticket.status)) return "This case has already been decided.";
      return heldByOther && !senior ? "Another staff member is handling this case." : null;
    case "close":
      if (ticket.status === "closed") return "This case is already closed.";
      return heldByOther && !senior ? "Another staff member is handling this case." : null;
    case "reopen": return isOpen(ticket.status) ? "This case is already open." : null;
  }
}
/** The ticket status a step leaves behind, or null when the step does not change it. */
export function ticketStatusAfter(action: TicketAction): string | null {
  return action === "resolve" ? "resolved" : action === "close" ? "closed" : action === "reopen" ? "open" : null;
}
/** The statuses a step may start from; the server changes the ticket only while it is still in one of them. */
export function ticketStatusesBefore(action: TicketAction): string[] {
  return action === "resolve" ? ["open", "pending"] : action === "close" ? ["open", "pending", "resolved"] : action === "reopen" ? ["resolved", "closed"] : [];
}

export type TimelineEntry = { at: string; kind: "opened" | "member" | "staff" | "step" | "note"; who: string | null; text: string };
const STEP_TEXT: Record<string, string> = { ticket_assigned: "Took the case", ticket_released: "Released the case", ticket_escalated: "Escalated the case", ticket_resolved: "Resolved the case", ticket_closed: "Closed the case", ticket_reopened: "Reopened the case" };
/** Everything that happened on a ticket, oldest first: when it was opened, each message, each step and each internal note. */
export function ticketTimeline(ticket: Pick<TicketCase, "created_at" | "user_id">, messages: readonly TicketMessage[], log: readonly TicketLog[]): TimelineEntry[] {
  const entries: TimelineEntry[] = [{ at: ticket.created_at, kind: "opened", who: ticket.user_id, text: "Ticket opened" }];
  for (const m of messages) entries.push({ at: m.created_at, kind: m.is_staff ? "staff" : "member", who: m.sender_id, text: m.body });
  for (const e of log) {
    if (e.action === "ticket_note") entries.push({ at: e.created_at, kind: "note", who: e.admin_id, text: e.reason ?? "" });
    else if (STEP_TEXT[e.action]) entries.push({ at: e.created_at, kind: "step", who: e.admin_id, text: e.reason ? `${STEP_TEXT[e.action]}: ${e.reason}` : STEP_TEXT[e.action]! });
  }
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

export type TicketFilter = { assignment?: "all" | "mine" | "unassigned"; stage?: TicketStage | "all" | "open"; priority?: string; words?: string; sinceDays?: number; now?: number };
export type TicketRow = TicketCase & { subject?: string; username?: string | null; category?: string; assigneeId: string | null; stage: TicketStage };
export function filterTickets<T extends TicketRow>(rows: readonly T[], viewerId: string, f: TicketFilter): T[] {
  const words = (f.words ?? "").trim().replace(/^@/, "").toLowerCase();
  const since = f.sinceDays ? (f.now ?? Date.now()) - f.sinceDays * 86_400_000 : 0;
  return rows.filter((r) => (f.assignment === "mine" ? r.assigneeId === viewerId : f.assignment === "unassigned" ? !r.assigneeId : true)
    && (!f.stage || f.stage === "all" ? true : f.stage === "open" ? r.stage !== "resolved" && r.stage !== "closed" : r.stage === f.stage)
    && (!f.priority || f.priority === "all" || r.priority === f.priority)
    && (!words || (r.username ?? "").toLowerCase().includes(words) || (r.subject ?? "").toLowerCase().includes(words) || ticketNumber(r.id).toLowerCase().includes(words) || r.user_id.startsWith(words))
    && (!since || Date.parse(r.created_at) >= since));
}
