/**
 * Admin Moderation & Audit History server functions.
 *
 * - User dossier (profile + store + counts + restrictions + risk)
 * - Account audit timeline (merged from account_audit_log)
 * - Moderation reports queue + actions
 * - Dispute lifecycle + reconciliation
 * - Evidence vault (review / lock / flag) + signed URLs
 * - Admin notes
 *
 * Every mutation writes to admin_action_log (tamper-evident) and emits an
 * account_audit_log event via the log_account_event RPC.
 */
import { OPEN_CASE_STATUSES, caseActionProblem, type ReportCase } from "./reportCases";
import { evidenceReviewAllowed } from "@/lib/evidenceReview";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isMissingRpc, planLifecycleTransition } from "./disputeWorkflow";
import { disputeActionProblem, type DisputeCase } from "./disputeCases";
import { assertStaffCodeUnlocked } from "./staffCode.server";

async function assertAdmin(userId: string) {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["admin", "owner", "moderator"]);
  if (!data || data.length === 0) throw new Error("forbidden");
}

async function logAdmin(args: {
  admin: string;
  action: string;
  table?: string;
  id?: string;
  subjectUserId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}) {
  await (supabaseAdmin.from("admin_action_log") as any).insert({
    admin_id: args.admin,
    action: args.action,
    target_table: args.table ?? null,
    target_id: args.id ?? null,
    subject_user_id: args.subjectUserId ?? null,
    before_state: args.before ?? null,
    after_state: args.after ?? null,
    reason: args.reason ?? null,
  });
}

async function logEvent(args: {
  subjectUserId: string;
  eventType: string;
  summary: string;
  severity?: "info" | "low" | "medium" | "high" | "critical";
  details?: Record<string, unknown>;
  actorUserId?: string | null;
  orderId?: string | null;
  streamId?: string | null;
  disputeId?: string | null;
  reportId?: string | null;
  evidenceId?: string | null;
  payoutId?: string | null;
}) {
  await (supabaseAdmin as any).rpc("log_account_event", {
    _subject_user_id: args.subjectUserId,
    _event_type: args.eventType,
    _summary: args.summary,
    _severity: args.severity ?? "info",
    _details: args.details ?? {},
    _actor_user_id: args.actorUserId ?? null,
    _order_id: args.orderId ?? null,
    _stream_id: args.streamId ?? null,
    _payment_intent_id: null,
    _dispute_id: args.disputeId ?? null,
    _payout_id: args.payoutId ?? null,
    _report_id: args.reportId ?? null,
    _evidence_id: args.evidenceId ?? null,
  });
}


// ============================================================
// USER DOSSIER + TIMELINE
// ============================================================

export const getUserDossierFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const uid = data.userId;

    const [profile, roles, storeHistory, usernameHistory, restrictions, riskScore, counts] =
      await Promise.all([
        supabaseAdmin.from("profiles").select("*").eq("id", uid).maybeSingle(),
        supabaseAdmin.from("user_roles").select("role").eq("user_id", uid),
        supabaseAdmin
          .from("store_name_history")
          .select("old_name, new_name, changed_at, changed_by")
          .eq("seller_id", uid)
          .order("changed_at", { ascending: false }),
        supabaseAdmin
          .from("username_history")
          .select("old_username, new_username, changed_at")
          .eq("user_id", uid)
          .order("changed_at", { ascending: false }),
        supabaseAdmin
          .from("buyer_restrictions")
          .select("*")
          .eq("user_id", uid)
          .order("created_at", { ascending: false }),
        supabaseAdmin
          .from("buyer_review_queue")
          .select("*")
          .eq("buyer_id", uid)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),

        Promise.all([
          supabaseAdmin
            .from("orders")
            .select("id", { count: "exact", head: true })
            .or(`buyer_id.eq.${uid},seller_id.eq.${uid}`),
          supabaseAdmin
            .from("disputes")
            .select("id", { count: "exact", head: true })
            .or(`reporter_id.eq.${uid},reported_user_id.eq.${uid}`),
          supabaseAdmin
            .from("moderation_reports")
            .select("id", { count: "exact", head: true })
            .eq("subject_user_id", uid),
          supabaseAdmin
            .from("payout_requests")
            .select("id", { count: "exact", head: true })
            .eq("user_id", uid),
        ]),
      ]);

    return {
      profile: profile.data,
      roles: (roles.data ?? []).map((r: any) => r.role),
      storeHistory: storeHistory.data ?? [],
      usernameHistory: usernameHistory.data ?? [],
      restrictions: restrictions.data ?? [],
      riskScore: riskScore.data ?? null,
      counts: {
        orders: counts[0].count ?? 0,
        disputes: counts[1].count ?? 0,
        reports: counts[2].count ?? 0,
        payouts: counts[3].count ?? 0,
      },
    };
  });

export const getUserAuditTimelineFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        userId: z.string().min(1),
        eventTypes: z.array(z.string()).optional(),
        severity: z.string().optional(),
        limit: z.number().min(1).max(200).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("account_audit_log")
      .select("*")
      .eq("subject_user_id", data.userId)
      .order("occurred_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (data.eventTypes?.length) q = q.in("event_type", data.eventTypes as any);
    if (data.severity) q = q.eq("severity", data.severity as any);
    const { data: rows } = await q;
    return { rows: rows ?? [] };
  });

export const searchUsersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        q: z.string().min(1).max(100).optional(),
        riskTier: z.string().optional(),
        hasRestrictions: z.boolean().optional(),
        limit: z.number().min(1).max(100).default(50),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("profiles")
      .select("id, username, shop_name, full_name, avatar_url, is_seller, created_at, verification_status")
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.q) {
      const raw = data.q.trim().replace(/^@+/, "");
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
        q = q.eq("id", raw.toLowerCase());
      } else {
        const safe = raw.replace(/[^\p{L}\p{N} _.\-]/gu, "").trim();
        if (safe) q = q.or(`username.ilike.%${safe}%,shop_name.ilike.%${safe}%,full_name.ilike.%${safe}%`);
      }
    }
    const { data: rows } = await q;
    return { rows: rows ?? [] };
  });

// ============================================================
// REPORTS
// ============================================================

export const listReportsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        status: z.enum(["open", "investigating", "resolved", "dismissed", "escalated"]).optional(),
        openOnly: z.boolean().optional(),
        limit: z.number().min(1).max(200).default(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("moderation_reports")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.status) q = q.eq("status", data.status);
    if (data.openOnly) q = q.in("status", [...OPEN_CASE_STATUSES]);
    const { data: rows, error } = await q;
    if (error) throw new Error("The queue could not be read.");
    return { rows: rows ?? [] };
  });

export const updateReportStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        reportId: z.string().min(1),
        status: z.enum(["open", "investigating", "resolved", "dismissed", "escalated"]),
        notes: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: before } = await supabaseAdmin
      .from("moderation_reports")
      .select("*")
      .eq("id", data.reportId)
      .maybeSingle();
    if (!before) throw new Error("not_found");
    // Conflict of interest, an already decided case, or a missing reason stops here.
    const problem = caseActionProblem(context.userId, before as ReportCase, data.status, data.notes);
    if (problem) throw new Error(problem);

    const patch: Record<string, unknown> = { status: data.status };
    if (data.notes) patch.resolution_notes = data.notes;
    if (["resolved", "dismissed"].includes(data.status)) {
      patch.resolved_at = new Date().toISOString();
      patch.resolved_by = context.userId;
    }
    const { data: after } = await context.supabase
      .from("moderation_reports")
      .update(patch as any)
      .eq("id", data.reportId)
      // Only a case that is still open changes, so two staff members cannot both decide it.
      .in("status", [...OPEN_CASE_STATUSES])
      .select()
      .maybeSingle();
    if (!after) throw new Error("This case has already been decided.");

    await logAdmin({
      admin: context.userId,
      action: `report.${data.status}`,
      table: "moderation_reports",
      id: data.reportId,
      subjectUserId: (before as any).subject_user_id,
      before,
      after,
      reason: data.notes,
    });
    if ((before as any).subject_user_id) {
      await logEvent({
        subjectUserId: (before as any).subject_user_id,
        eventType: "admin_action",
        summary: `Report ${data.status}`,
        severity: data.status === "escalated" ? "high" : "medium",
        actorUserId: context.userId,
        reportId: data.reportId,
        details: { notes: data.notes },
      });
    }
    return { ok: true };
  });

/** Staff take an open case for themselves; a case someone else holds can be taken over only by the Owner or an Administrator. */
export const assignReportToMeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ reportId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: before } = await supabaseAdmin.from("moderation_reports").select("*").eq("id", data.reportId).maybeSingle();
    if (!before) throw new Error("not_found");
    const report = before as ReportCase;
    if (context.userId === report.reporter_id || context.userId === report.subject_user_id) throw new Error("You are part of this case, so another staff member must handle it.");
    if (!(OPEN_CASE_STATUSES as readonly string[]).includes(report.status)) throw new Error("This case has already been decided.");
    if (report.assigned_admin_id && report.assigned_admin_id !== context.userId) {
      const { data: lead } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId).in("role", ["admin", "owner"]);
      if (!lead?.length) throw new Error("This case is assigned to another staff member.");
    }
    const { data: after } = await context.supabase.from("moderation_reports").update({ assigned_admin_id: context.userId, ...(report.status === "open" ? { status: "investigating" as const } : {}) })
      .eq("id", data.reportId).in("status", [...OPEN_CASE_STATUSES]).select().maybeSingle();
    if (!after) throw new Error("This case has already been decided.");
    await logAdmin({ admin: context.userId, action: "report.assigned", table: "moderation_reports", id: data.reportId, ...(report.subject_user_id ? { subjectUserId: report.subject_user_id } : {}), before, after, reason: "Assigned to self" });
    return { ok: true };
  });

// ============================================================
// DISPUTES
// ============================================================

export const listDisputesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        lifecycle: z.string().optional(),
        openOnly: z.boolean().optional(),
        limit: z.number().min(1).max(200).default(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("disputes")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.lifecycle) q = q.eq("lifecycle_status", data.lifecycle as any);
    if (data.openOnly) q = q.is("closed_at", null).is("resolved_at", null);
    const { data: rows, error } = await q;
    if (error) throw new Error("The queue could not be read.");
    return { rows: rows ?? [] };
  });

export const updateDisputeLifecycleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        disputeId: z.string().min(1),
        lifecycle: z.enum([
          "opened",
          "evidence_pending",
          "under_review",
          "escalated",
          "resolved_refund",
          "resolved_rebook",
          "resolved_partial",
          "rejected",
          "closed",
        ]),
        notes: z.string().max(2000).optional(),
        rebookOrderId: z.string().min(1).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: before } = await supabaseAdmin
      .from("disputes")
      .select("*")
      .eq("id", data.disputeId)
      .maybeSingle();
    if (!before) throw new Error("not_found");
    // A staff member who is a party to the dispute cannot act on it, a closed dispute is not decided again, and a
    // deciding step needs a written reason. The workflow functions below still apply every dispute and appeal rule.
    const refusal = disputeActionProblem(context.userId, before as unknown as DisputeCase, data.lifecycle, data.notes);
    if (refusal) throw new Error(refusal);

    // V7: every change runs as the signed-in staff member through the workflow
    // functions, which re-check role, decision, appeal and closure rules.
    const rpc = context.supabase.rpc as any;
    const plan = planLifecycleTransition(data.lifecycle, !!(before as any).initial_decision_recorded);
    let rpcError: { code?: string; message?: string } | null = null;
    if (plan.kind === "unsupported") throw new Error(plan.reason);
    if (plan.kind === "close") {
      ({ error: rpcError } = await rpc("close_dispute_formal", { p_dispute_id: data.disputeId, p_closure_reason: data.notes ?? "" }));
    } else {
      if (plan.kind === "decision") {
        ({ error: rpcError } = await rpc("record_initial_dispute_decision", {
          p_dispute_id: data.disputeId, p_outcome: plan.outcome, p_summary: data.notes ?? "",
        }));
      }
      if (!rpcError) {
        ({ error: rpcError } = await rpc("set_dispute_review_stage", {
          p_dispute_id: data.disputeId, p_stage: plan.stage, p_note: data.notes ?? null,
          p_rebook_order_id: plan.stage === "resolved_rebook" ? data.rebookOrderId ?? null : null,
        }));
      }
    }
    if (isMissingRpc(rpcError)) {
      // Pre-V7 database only: legacy write until the dispute migration is applied.
      const patch: Record<string, unknown> = { lifecycle_status: data.lifecycle };
      // Staff notes are never written to participant-readable dispute columns.
      // V7 stores them in dispute_internal_notes; logAdmin retains this legacy
      // fallback's staff audit without exposing the note to either party.
      if (data.rebookOrderId) patch.rebook_order_id = data.rebookOrderId;
      if (data.lifecycle === "escalated") { patch.escalated_at = new Date().toISOString(); patch.escalated_by = context.userId; }
      if (data.lifecycle.startsWith("resolved")) {
        patch.reconciled_at = new Date().toISOString(); patch.status = "resolved";
        patch.resolved_at = new Date().toISOString(); patch.resolved_by = context.userId;
      }
      const { error } = await supabaseAdmin.from("disputes").update(patch as any).eq("id", data.disputeId);
      rpcError = error;
    }
    if (rpcError) throw new Error(rpcError.message ?? "Dispute update failed");

    const { data: after } = await supabaseAdmin
      .from("disputes")
      .select("*")
      .eq("id", data.disputeId)
      .maybeSingle();

    await logAdmin({
      admin: context.userId,
      action: `dispute.${data.lifecycle}`,
      table: "disputes",
      id: data.disputeId,
      subjectUserId: (before as any).reported_user_id ?? (before as any).reporter_id,
      before,
      after,
      reason: data.notes,
    });

    // Notify buyer + seller
    const targets = [
      (before as any).reporter_id,
      (before as any).reported_user_id,
    ].filter(Boolean);
    for (const uid of targets) {
      await supabaseAdmin.from("notifications").insert({
        user_id: uid,
        type:
          data.lifecycle === "escalated"
            ? "dispute_escalated"
            : data.lifecycle.startsWith("resolved")
              ? "dispute_resolved"
              : "dispute_status_changed",
        body: `Dispute status: ${data.lifecycle.replace(/_/g, " ")}`,
        link: `/disputes/${data.disputeId}`,
      });
    }

    return { ok: true };
  });

export const runReconciliationCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ disputeId: z.string().min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: dispute } = await supabaseAdmin
      .from("disputes")
      .select("*, order:orders(id, amount, payment_status, stripe_payment_intent_id)")
      .eq("id", data.disputeId)
      .maybeSingle();
    if (!dispute) throw new Error("not_found");

    const checks: { label: string; ok: boolean; detail?: string }[] = [];
    const order: any = (dispute as any).order;
    checks.push({
      label: "Order linked",
      ok: !!order,
      detail: order ? `Order ${order.id}` : "No order on dispute",
    });
    if (order) {
      checks.push({
        label: "Payment intent present",
        ok: !!order.stripe_payment_intent_id,
        detail: order.stripe_payment_intent_id ?? "—",
      });
      checks.push({
        label: "Payment status final",
        ok: ["paid", "refunded", "partially_refunded"].includes(order.payment_status),
        detail: order.payment_status,
      });
    }
    if ((dispute as any).rebook_order_id) {
      const { data: rebook } = await supabaseAdmin
        .from("orders")
        .select("id, amount, payment_status")
        .eq("id", (dispute as any).rebook_order_id)
        .maybeSingle();
      checks.push({
        label: "Rebook order paid",
        ok: !!rebook && rebook.payment_status === "paid",
        detail: rebook ? `${rebook.payment_status} (${rebook.amount})` : "missing",
      });
    }
    return { checks, dispute };
  });

// ============================================================
// EVIDENCE
// ============================================================

export const listEvidenceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        status: z.enum(["pending", "approved", "rejected", "flagged", "locked"]).optional(),
        disputeId: z.string().min(1).optional(),
        reportId: z.string().min(1).optional(),
        limit: z.number().min(1).max(200).default(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("moderation_evidence")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.status) q = q.eq("status", data.status);
    if (data.disputeId) q = q.eq("dispute_id", data.disputeId);
    if (data.reportId) q = q.eq("report_id", data.reportId);
    const { data: rows } = await q;
    return { rows: rows ?? [] };
  });

export const reviewEvidenceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        evidenceId: z.string().min(1),
        status: z.enum(["approved", "rejected", "flagged", "locked"]),
        notes: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: before } = await supabaseAdmin
      .from("moderation_evidence")
      .select("*")
      .eq("id", data.evidenceId)
      .maybeSingle();
    if (!before) throw new Error("not_found");
    // Evidence is reviewed independently: the person who uploaded it can never be the one who approves or rejects it.
    if (!evidenceReviewAllowed((before as any).uploaded_by, context.userId)) throw new Error("You can't review evidence you uploaded. Another staff member must review it.");
    if ((before as any).locked && data.status !== "locked") {
      throw new Error("Evidence is locked");
    }
    const patch: Record<string, unknown> = {
      status: data.status,
      review_notes: data.notes ?? null,
      reviewed_by: context.userId,
      reviewed_at: new Date().toISOString(),
    };
    if (data.status === "locked") patch.locked = true;
    const { data: after } = await supabaseAdmin
      .from("moderation_evidence")
      .update(patch as any)
      .eq("id", data.evidenceId)
      .select()
      .maybeSingle();

    await logAdmin({
      admin: context.userId,
      action: `evidence.${data.status}`,
      table: "moderation_evidence",
      id: data.evidenceId,
      subjectUserId: (before as any).uploaded_by,
      before,
      after,
      reason: data.notes,
    });
    return { ok: true };
  });

// Evidence files are delivered by the server on each request, after checking the
// caller is still staff. No shareable link is issued, so removing a staff
// member's access stops their viewing immediately.
export const getEvidenceFileFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ evidenceId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    const { data: row } = await supabaseAdmin
      .from("moderation_evidence")
      .select("id, storage_path, mime_type")
      .eq("id", data.evidenceId)
      .maybeSingle();
    const path = (row as { storage_path?: string | null } | null)?.storage_path;
    if (!path) throw new Error("not_found");
    const { data: blob, error } = await supabaseAdmin.storage.from("moderation-evidence").download(path);
    if (error || !blob) throw new Error("not_found");
    if (blob.size > 15_000_000) throw new Error("file_too_large");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { mimeType: (row as { mime_type?: string | null }).mime_type || blob.type || "application/octet-stream", base64: btoa(bin) };
  });

// ============================================================
// ADMIN NOTES + GLOBAL AUDIT FIREHOSE
// ============================================================

export const addAdminNoteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        subjectUserId: z.string().min(1),
        note: z.string().min(1).max(2000),
        severity: z.enum(["info", "low", "medium", "high", "critical"]).default("info"),
        notifyUser: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    await logEvent({
      subjectUserId: data.subjectUserId,
      eventType: data.notifyUser ? "warning_issued" : "admin_note",
      summary: data.note.slice(0, 200),
      severity: data.severity,
      actorUserId: context.userId,
      details: { full: data.note },
    });
    await logAdmin({
      admin: context.userId,
      action: data.notifyUser ? "warning.issued" : "note.added",
      subjectUserId: data.subjectUserId,
      after: { note: data.note, severity: data.severity },
    });
    if (data.notifyUser) {
      await supabaseAdmin.from("notifications").insert({
        user_id: data.subjectUserId,
        type: "admin_warning_issued",
        body: `Admin warning: ${data.note.slice(0, 400)}`,
        link: `/profile`,
      });
    }
    return { ok: true };
  });

export const getGlobalAuditFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        eventTypes: z.array(z.string()).optional(),
        severity: z.string().optional(),
        limit: z.number().min(1).max(200).default(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    await assertStaffCodeUnlocked(context.supabase);
    let q = supabaseAdmin
      .from("account_audit_log")
      .select("*")
      .order("occurred_at", { ascending: false })
      .limit(data.limit);
    if (data.eventTypes?.length) q = q.in("event_type", data.eventTypes as any);
    if (data.severity) q = q.eq("severity", data.severity as any);
    const { data: rows } = await q;

    const userIds = Array.from(
      new Set((rows ?? []).flatMap((r: any) => [r.subject_user_id, r.actor_user_id].filter(Boolean))),
    );
    let profileMap: Record<string, { username: string; shop_name: string | null }> = {};
    if (userIds.length) {
      const { data: profiles } = await supabaseAdmin
        .from("profiles")
        .select("id, username, shop_name")
        .in("id", userIds);
      profileMap = Object.fromEntries(
        (profiles ?? []).map((p: any) => [p.id, { username: p.username, shop_name: p.shop_name }]),
      );
    }
    return { rows: rows ?? [], profiles: profileMap };
  });
