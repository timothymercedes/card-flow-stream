import { describe, expect, it } from "vitest";
import { filterTickets, memberWaitingSeconds, ticketActionProblem, ticketNumber, ticketStage, ticketState, ticketStatusesBefore, ticketTimeline, type TicketCase, type TicketLog } from "./ticketCases";

const ticket: TicketCase = { id: "aaaaaaaa-0000-4000-8000-000000000001", user_id: "member", reported_user_id: "reported", status: "open", priority: "normal", created_at: "2026-12-01T10:00:00Z" };
const log = (action: string, admin: string, at: string, reason: string | null = null, after: { assignee?: string } | null = null): TicketLog => ({ id: at, admin_id: admin, action, reason, after_state: after, created_at: at });
const support = { id: "sam", roles: ["support"] }, admin = { id: "ada", roles: ["admin"] };
const none = ticketState([]);

describe("support ticket cases", () => {
  it("reads who holds a case and whether it is escalated from its history, in order", () => {
    const state = ticketState([log("ticket_escalated", "sam", "2026-12-01T12:00:00Z"), log("ticket_assigned", "sam", "2026-12-01T11:00:00Z", null, { assignee: "sam" }), log("ticket_released", "sam", "2026-12-01T13:00:00Z"), log("ticket_assigned", "ada", "2026-12-01T14:00:00Z", null, { assignee: "ada" })]);
    expect(state).toEqual({ assigneeId: "ada", assignedAt: "2026-12-01T14:00:00Z", escalated: true });
    expect(ticketState([log("ticket_escalated", "sam", "1"), log("ticket_resolved", "sam", "2")]).escalated).toBe(false);
  });
  it("keeps staff out of a case they are part of", () => {
    expect(ticketActionProblem({ id: "member", roles: ["admin"] }, ticket, none, "resolve", "handled it fully")).toMatch(/part of this case/);
    expect(ticketActionProblem({ id: "reported", roles: ["owner"] }, ticket, none, "note", "hello")).toMatch(/part of this case/);
  });
  it("needs a written reason to escalate, resolve, close or reopen", () => {
    for (const step of ["escalate", "resolve", "close"] as const) expect(ticketActionProblem(support, ticket, none, step, "short")).toMatch(/Write the reason/);
    expect(ticketActionProblem(support, ticket, none, "resolve", "Replaced the label and confirmed delivery.")).toBeNull();
  });
  it("never decides a case twice", () => {
    const resolved = { ...ticket, status: "resolved" }, closed = { ...ticket, status: "closed" };
    expect(ticketActionProblem(support, resolved, none, "resolve", "Trying to resolve it again")).toBe("This case has already been decided.");
    expect(ticketActionProblem(support, closed, none, "close", "Trying to close it again")).toBe("This case is already closed.");
    expect(ticketActionProblem(support, resolved, none, "close", "Member confirmed, closing now")).toBeNull();
    expect(ticketActionProblem(support, ticket, none, "reopen", "Member wrote back again")).toBe("This case is already open.");
    expect(ticketStatusesBefore("resolve")).toEqual(["open", "pending"]);
  });
  it("leaves a case with its assigned staff member unless an Administrator or the Owner steps in", () => {
    const held = { assigneeId: "other", assignedAt: "x", escalated: false };
    expect(ticketActionProblem(support, ticket, held, "assign_me")).toMatch(/assigned to another staff member/);
    expect(ticketActionProblem(support, ticket, held, "resolve", "I would like to resolve this")).toMatch(/Another staff member/);
    expect(ticketActionProblem(admin, ticket, held, "assign_me")).toBeNull();
    expect(ticketActionProblem(support, ticket, { ...held, assigneeId: "sam" }, "assign_me")).toMatch(/already assigned to you/);
  });
  it("shows the stage from the status, the holder and who wrote last", () => {
    const msg = (is_staff: boolean) => ({ is_staff });
    expect(ticketStage(ticket, none, [])).toBe("new");
    expect(ticketStage(ticket, { assigneeId: "sam", assignedAt: "x", escalated: false }, [])).toBe("assigned");
    expect(ticketStage(ticket, none, [msg(false), msg(true)])).toBe("waiting_member");
    expect(ticketStage(ticket, none, [msg(true), msg(false)])).toBe("under_review");
    expect(ticketStage(ticket, { assigneeId: null, assignedAt: null, escalated: true }, [msg(true)])).toBe("escalated");
    expect(ticketStage({ status: "closed" }, { assigneeId: null, assignedAt: null, escalated: true }, [])).toBe("closed");
  });
  it("counts the member's wait only while the ticket is open and the last word is theirs", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(memberWaitingSeconds(ticket, [], now)).toBe(7200);
    expect(memberWaitingSeconds(ticket, [{ is_staff: true, created_at: "2026-12-01T11:00:00Z" }], now)).toBeNull();
    expect(memberWaitingSeconds(ticket, [{ is_staff: true, created_at: "2026-12-01T11:00:00Z" }, { is_staff: false, created_at: "2026-12-01T11:30:00Z" }], now)).toBe(1800);
    expect(memberWaitingSeconds({ ...ticket, status: "resolved" }, [], now)).toBeNull();
  });
  it("builds one timeline of the opening, every message, every step and every internal note", () => {
    const timeline = ticketTimeline(ticket, [{ id: "m1", sender_id: "member", is_staff: false, body: "Where is my order?", created_at: "2026-12-01T10:05:00Z" }],
      [log("ticket_note", "sam", "2026-12-01T10:20:00Z", "Carrier shows a delay."), log("ticket_assigned", "sam", "2026-12-01T10:10:00Z"), log("ticket_resolved", "sam", "2026-12-01T11:00:00Z", "Delivered and confirmed.")]);
    expect(timeline.map((e) => e.kind)).toEqual(["opened", "member", "step", "note", "step"]);
    expect(timeline[4]!.text).toBe("Resolved the case: Delivered and confirmed.");
  });
  it("filters by holder, stage, priority, member and case number", () => {
    const rows = [{ ...ticket, subject: "Late parcel", username: "alice", assigneeId: "sam", stage: "assigned" as const }, { ...ticket, id: "bbbbbbbb-0000-4000-8000-000000000002", priority: "urgent", username: "bob", assigneeId: null, stage: "resolved" as const }];
    expect(filterTickets(rows, "sam", { assignment: "mine" })).toHaveLength(1);
    expect(filterTickets(rows, "sam", { assignment: "unassigned" })[0]!.username).toBe("bob");
    expect(filterTickets(rows, "sam", { stage: "open" })).toHaveLength(1);
    expect(filterTickets(rows, "sam", { priority: "urgent" })).toHaveLength(1);
    expect(filterTickets(rows, "sam", { words: "@ali" })).toHaveLength(1);
    expect(filterTickets(rows, "sam", { words: ticketNumber(rows[1]!.id) })).toHaveLength(1);
  });
});
