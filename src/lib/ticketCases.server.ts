// Support ticket cases: server side. Every call first proves the caller is active staff, and every step is written to
// the administration history before the answer is returned.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { TICKET_LOG_ACTION, ticketActionProblem, ticketStage, ticketState, ticketStatusAfter, ticketStatusesBefore, type TicketAction, type TicketCase, type TicketLog, type TicketMessage } from "./ticketCases";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;
const STAFF = ["owner", "admin", "moderator", "support"] as const;

/** The caller's active staff roles (none for suspended, banned or removed staff). Throws when they hold none. */
export async function caseStaffRoles(userId: string): Promise<string[]> {
  const held = await Promise.all(STAFF.map(async (role) => ((await db.rpc("has_role", { _user_id: userId, _role: role })).data === true ? role : null)));
  const roles = held.filter((r): r is (typeof STAFF)[number] => !!r);
  if (!roles.length) throw new Error("Staff access required.");
  return roles;
}

async function names(ids: readonly (string | null | undefined)[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return {};
  const { data } = await db.from("profiles").select("id,username").in("id", wanted);
  return Object.fromEntries(((data ?? []) as { id: string; username: string | null }[]).filter((p) => p.username).map((p) => [p.id, p.username as string]));
}
const logOf = async (ticketIds: readonly string[]): Promise<(TicketLog & { target_id: string })[]> => {
  if (!ticketIds.length) return [];
  const { data, error } = await db.from("admin_action_log").select("id,admin_id,action,reason,after_state,created_at,target_id").eq("target_table", "support_tickets").in("target_id", ticketIds).order("created_at", { ascending: true }).limit(5000);
  if (error) throw new Error("The case history is unavailable.");
  return (data ?? []) as (TicketLog & { target_id: string })[];
};

/** Every ticket (latest 300) with its holder and stage, for the case list. */
export async function ticketList(staffId: string) {
  await caseStaffRoles(staffId);
  const { data, error } = await db.from("support_tickets").select("id,user_id,category,subject,status,priority,order_id,stream_id,reported_user_id,created_at,updated_at").order("created_at", { ascending: false }).limit(300);
  if (error) throw new Error("Support tickets are unavailable.");
  const tickets = (data ?? []) as (TicketCase & { subject: string; category: string; updated_at: string })[];
  const ids = tickets.map((t) => t.id);
  const [log, messages] = await Promise.all([logOf(ids), ids.length ? db.from("support_ticket_messages").select("ticket_id,is_staff,created_at").in("ticket_id", ids).order("created_at", { ascending: true }).limit(10000) : { data: [] }]);
  const byTicket = new Map<string, { is_staff: boolean; created_at: string }[]>();
  for (const m of ((messages.data ?? []) as { ticket_id: string; is_staff: boolean; created_at: string }[])) byTicket.set(m.ticket_id, [...(byTicket.get(m.ticket_id) ?? []), m]);
  const states = new Map(ids.map((id) => [id, ticketState(log.filter((e) => e.target_id === id))]));
  const who = await names([...tickets.map((t) => t.user_id), ...[...states.values()].map((s) => s.assigneeId)]);
  return { viewerId: staffId, rows: tickets.map((t) => {
    const state = states.get(t.id)!, thread = byTicket.get(t.id) ?? [], last = thread[thread.length - 1];
    return { ...t, username: who[t.user_id] ?? null, assigneeId: state.assigneeId, assigneeName: state.assigneeId ? who[state.assigneeId] ?? null : null, stage: ticketStage(t, state, thread),
      waitingSince: (t.status === "open" || t.status === "pending") && !last?.is_staff ? last?.created_at ?? t.created_at : null };
  }) };
}

/** One ticket as a case: the ticket, its conversation, its history, who holds it and what is already known about the member. */
export async function ticketCase(staffId: string, ticketId: string) {
  const roles = await caseStaffRoles(staffId);
  const { data: ticket } = await db.from("support_tickets").select("id,user_id,category,subject,status,priority,order_id,stream_id,reported_user_id,attachments,created_at,updated_at").eq("id", ticketId).maybeSingle();
  if (!ticket) throw new Error("That ticket was not found.");
  const [messages, log, member, restrictions, otherTickets, reportsAbout, order] = await Promise.all([
    db.from("support_ticket_messages").select("id,sender_id,is_staff,body,created_at").eq("ticket_id", ticketId).order("created_at", { ascending: true }).limit(1000),
    logOf([ticketId]),
    db.from("profiles").select("id,username,created_at,verification_status,seller_status").eq("id", ticket.user_id).maybeSingle(),
    db.from("user_suspensions").select("id,type,reason,expires_at,created_at").eq("user_id", ticket.user_id).eq("active", true).limit(20),
    db.from("support_tickets").select("id,subject,status,created_at").eq("user_id", ticket.user_id).neq("id", ticketId).order("created_at", { ascending: false }).limit(10),
    db.from("moderation_reports").select("id", { count: "exact", head: true }).eq("subject_user_id", ticket.user_id),
    ticket.order_id ? db.from("orders").select("id,order_number,status,payment_status,shipping_status,created_at").eq("id", ticket.order_id).maybeSingle() : { data: null },
  ]);
  const thread = (messages.data ?? []) as TicketMessage[];
  const state = ticketState(log);
  const who = await names([ticket.user_id, ticket.reported_user_id, state.assigneeId, ...thread.map((m) => m.sender_id), ...log.map((e) => e.admin_id)]);
  return { viewer: { id: staffId, roles }, ticket: ticket as TicketCase & { subject: string; category: string; order_id: string | null; stream_id: string | null; attachments: string[] | null },
    messages: thread, log: log.map(({ target_id: _t, ...e }) => e), state, stage: ticketStage(ticket, state, thread), names: who,
    member: member.data as { id: string; username: string | null; created_at: string; verification_status: string | null; seller_status: string | null } | null,
    restrictions: (restrictions.data ?? []) as { id: string; type: string | null; reason: string | null; expires_at: string | null; created_at: string }[],
    otherTickets: (otherTickets.data ?? []) as { id: string; subject: string; status: string; created_at: string }[], reportsAboutMember: reportsAbout.count ?? 0,
    order: order.data as { id: string; order_number: string | null; status: string | null; payment_status: string | null; shipping_status: string | null; created_at: string } | null };
}

/** Takes one step on a ticket. The rule is re-checked here against the ticket as it is now, and a status changes only from the statuses the step allows, so two staff members can never decide the same case. */
export async function ticketStep(staffId: string, ticketId: string, action: TicketAction, note: string) {
  const roles = await caseStaffRoles(staffId);
  const { data: ticket } = await db.from("support_tickets").select("id,user_id,reported_user_id,status,priority,created_at").eq("id", ticketId).maybeSingle();
  if (!ticket) throw new Error("That ticket was not found.");
  const state = ticketState(await logOf([ticketId]));
  const problem = ticketActionProblem({ id: staffId, roles }, ticket as TicketCase, state, action, note);
  if (problem) throw new Error(problem);
  const next = ticketStatusAfter(action);
  if (next) {
    const { data: changed, error } = await db.from("support_tickets").update({ status: next }).eq("id", ticketId).in("status", ticketStatusesBefore(action)).select("id");
    if (error) throw new Error("The ticket could not be updated.");
    if (!changed?.length) throw new Error("This case was just changed by someone else. Reload it to see where it stands.");
  }
  const text = note.trim().slice(0, 2000) || null;
  const { error: logError } = await db.from("admin_action_log").insert({ admin_id: staffId, action: TICKET_LOG_ACTION[action], target_table: "support_tickets", target_id: ticketId, subject_user_id: ticket.user_id,
    reason: text, before_state: { status: ticket.status, assignee: state.assigneeId, escalated: state.escalated }, after_state: { status: next ?? ticket.status, ...(action === "assign_me" ? { assignee: staffId } : {}) } });
  if (logError) throw new Error("The step could not be recorded, so it was not completed. Try again.");
  if ((action === "resolve" || action === "close" || action === "reopen") && ticket.user_id) {
    const { sendEventEmail } = await import("./eventEmails.server");
    const word = action === "resolve" ? "resolved" : action === "close" ? "closed" : "reopened";
    await sendEventEmail(db, ticket.user_id, "support_ticket", { eventId: `${action}-${ticketId}-${ticket.status}`, reference: `Ticket ${ticketId.slice(0, 8).toUpperCase()}`, path: "/support",
      headline: `Your support request was ${word}`, detail: "Open Support to read the team's answer. You can reply there if you still need help." });
  }
  return { ok: true as const, status: next ?? (ticket.status as string) };
}

/** Owner only: how many cases each staff member holds and has completed, from the same records the case screens write. */
export async function staffCaseLoad(ownerId: string) {
  if ((await db.rpc("has_role", { _user_id: ownerId, _role: "owner" })).data !== true) throw new Error("Owner access required.");
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [open, log, reports, done] = await Promise.all([
    db.from("support_tickets").select("id").in("status", ["open", "pending"]).limit(1000),
    db.from("admin_action_log").select("admin_id,action,target_id,created_at,after_state").eq("target_table", "support_tickets").order("created_at", { ascending: true }).limit(10000),
    db.from("moderation_reports").select("assigned_admin_id,status").in("status", ["open", "investigating", "escalated"]).not("assigned_admin_id", "is", null).limit(2000),
    db.from("moderation_reports").select("resolved_by,status,resolved_at").gte("resolved_at", since).not("resolved_by", "is", null).limit(2000),
  ]);
  const load: Record<string, { assignedOpen: number; completed30: number; escalated30: number }> = {};
  const at = (id: string) => (load[id] ??= { assignedOpen: 0, completed30: 0, escalated30: 0 });
  const entries = (log.data ?? []) as (TicketLog & { target_id: string })[];
  for (const t of ((open.data ?? []) as { id: string }[])) { const holder = ticketState(entries.filter((e) => e.target_id === t.id)).assigneeId; if (holder) at(holder).assignedOpen += 1; }
  for (const e of entries) if (e.created_at >= since) { if (e.action === "ticket_resolved" || e.action === "ticket_closed") at(e.admin_id).completed30 += 1; if (e.action === "ticket_escalated") at(e.admin_id).escalated30 += 1; }
  for (const r of ((reports.data ?? []) as { assigned_admin_id: string; status: string }[])) at(r.assigned_admin_id).assignedOpen += 1;
  for (const r of ((done.data ?? []) as { resolved_by: string }[])) at(r.resolved_by).completed30 += 1;
  return { load, since };
}

/** Staff only: one member's activity across the platform (live shows, trades, Vault, tickets, security alerts, linked-account reviews), for the member record. A figure that could not be read comes back as null, never as zero. */
export async function memberActivitySummary(staffId: string, memberId: string) {
  await caseStaffRoles(staffId);
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { try { const r = await q; return r.error ? null : r.count ?? 0; } catch { return null; } };
  const head = { count: "exact", head: true } as const;
  const [shows, trades, vault, tickets, alertsOpen, links, recentShows, recentTickets, recentAlerts] = await Promise.all([
    count(db.from("live_streams").select("id", head).eq("seller_id", memberId)),
    count(db.from("trades").select("id", head).or(`from_user.eq.${memberId},to_user.eq.${memberId}`)),
    count(db.from("vault_cards").select("id", head).eq("user_id", memberId)),
    count(db.from("support_tickets").select("id", head).eq("user_id", memberId)),
    count(db.from("security_events").select("id", head).eq("user_id", memberId).eq("status", "open")),
    count(db.from("account_link_reviews").select("id", head).or(`user_a.eq.${memberId},user_b.eq.${memberId}`)),
    db.from("live_streams").select("id,title,status,created_at").eq("seller_id", memberId).order("created_at", { ascending: false }).limit(5),
    db.from("support_tickets").select("id,subject,status,created_at").eq("user_id", memberId).order("created_at", { ascending: false }).limit(5),
    db.from("security_events").select("id,event,risk_level,status,created_at").eq("user_id", memberId).order("created_at", { ascending: false }).limit(5),
  ]);
  return { counts: { shows, trades, vault, tickets, alertsOpen, links },
    recentShows: (recentShows.data ?? []) as { id: string; title: string | null; status: string | null; created_at: string }[],
    recentTickets: (recentTickets.data ?? []) as { id: string; subject: string; status: string; created_at: string }[],
    recentAlerts: (recentAlerts.data ?? []) as { id: string; event: string; risk_level: string | null; status: string | null; created_at: string }[] };
}
