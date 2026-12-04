import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type EvidenceItem = { id: string; kind: "photo" | "video"; source: string; status: string; capturedAt: string | null; flags: string[] };
export type OrderEvidence = { orderId: string; photoStatus: string; videoStatus: string; items: EvidenceItem[] };

const uuid = z.string().uuid();
const toItem = (e: any): EvidenceItem => ({ id: e.id, kind: e.kind, source: e.capture_source, status: e.status, capturedAt: e.captured_at, flags: e.quality_flags ?? [] });

/** Evidence for the caller's own orders (as buyer or seller). Other people's orders are silently left out. */
export const getSaleEvidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderIds: z.array(uuid).max(200) }).parse(d))
  .handler(async ({ data, context }): Promise<OrderEvidence[]> => {
    if (!data.orderIds.length) return [];
    const { evidenceDb: db } = await import("./saleEvidence.server");
    const { data: mine } = await db.from("orders").select("id,buyer_id,seller_id").in("id", data.orderIds);
    const allowed = ((mine ?? []) as any[]).filter((o) => o.buyer_id === context.userId || o.seller_id === context.userId);
    if (!allowed.length) return [];
    const ids = allowed.map((o) => o.id as string);
    const [sum, ev] = await Promise.all([
      db.from("live_sale_evidence_orders").select("order_id,photo_status,video_status").in("order_id", ids),
      db.from("live_sale_evidence").select("id,order_id,kind,capture_source,status,captured_at,quality_flags").in("order_id", ids).in("status", ["verified", "deleted"]).order("created_at"),
    ]);
    return ((sum.data ?? []) as any[]).map((s) => ({
      orderId: s.order_id, photoStatus: s.photo_status, videoStatus: s.video_status,
      items: ((ev.data ?? []) as any[]).filter((e) => e.order_id === s.order_id).map(toItem),
    }));
  });

export const reportEvidenceFailure = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: uuid, kind: z.enum(["photo", "video"]), source: z.enum(["manual_f8", "manual_voice", "manual_touch", "auto_backup", "auto_clip"]), reason: z.string().max(200), final: z.boolean() }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const { evidenceDb: db } = await import("./saleEvidence.server");
    const r = await db.rpc("live_evidence_fail", { _order_id: data.orderId, _seller: context.userId, _kind: data.kind, _source: data.source, _reason: data.reason, _final: data.final });
    return { ok: !!r.data?.ok };
  });

/** Marks a stored video verified only when the bytes the seller's browser actually played match the stored bytes. */
export const confirmVideoPlayback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ evidenceId: uuid, sha256: z.string().regex(/^[0-9a-f]{64}$/), flags: z.array(z.enum(["blank", "frozen"])).max(2) }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean; reason?: string }> => {
    const { evidenceDb: db } = await import("./saleEvidence.server");
    const r = await db.rpc("live_evidence_confirm_playback", { _evidence_id: data.evidenceId, _seller: context.userId, _sha256: data.sha256, _flags: data.flags });
    return r.data?.ok ? { ok: true } : { ok: false, reason: r.data?.reason ?? "unavailable" };
  });

// ───────────── Staff ─────────────
export type AdminEvidenceRow = { orderId: string; orderNumber: string; title: string; createdAt: string; seller: string | null; buyer: string | null; streamId: string | null; photoStatus: string; videoStatus: string; caseCount: number };
export type AdminEvidenceDetail = {
  tier: "owner" | "admin" | "moderator" | "support";
  order: Record<string, string | number | null>;
  evidence: (EvidenceItem & { bytes: number | null; verifiedAt: string | null; failure: string | null; deletedAt: string | null; deletionMode: string | null })[];
  cases: { type: string; id: string; status: string; open: boolean }[];
  holds: { id: string; type: string; reason: string; placedBy: string; placedAt: string; releasedBy: string | null; releasedAt: string | null; releaseNote: string | null }[];
  requests: { id: string; status: string; requestedBy: string; requestedAt: string; justification: string; caseCount: number; firstApprover: string | null; firstAt: string | null; firstNote: string | null; secondApprover: string | null; secondAt: string | null; secondNote: string | null; closingNote: string | null; mine: boolean }[];
  audit: { at: string; actor: string | null; action: string; details: string }[];
  deliveryConfirmedAt: string | null;
};

async function staffTierOf(userId: string) {
  const { staffRoles } = await import("./saleEvidence.server");
  const { staffTier } = await import("./staffPortal");
  const tier = staffTier(await staffRoles(userId));
  if (!tier) throw new Error("Staff access required.");
  return tier;
}
async function usernames(db: any, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((v): v is string => !!v))];
  const map = new Map<string, string>();
  if (list.length) { const { data } = await db.from("profiles").select("id,username").in("id", list); for (const p of (data ?? []) as any[]) map.set(p.id, p.username); }
  return (id: string | null | undefined) => (id ? map.get(id) ?? id.slice(0, 8) : null);
}

/** Find live sales by order number or ID, seller username, show ID or dispute ID; or list sales with missing evidence. */
export const adminSearchEvidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(80), view: z.enum(["search", "missing", "requests"]) }).parse(d))
  .handler(async ({ data, context }): Promise<{ rows: AdminEvidenceRow[]; error?: string }> => {
    await staffTierOf(context.userId);
    const { evidenceDb: db } = await import("./saleEvidence.server");
    const q = data.q.trim();
    const isId = uuid.safeParse(q).success;
    let orderIds: string[] = [];
    if (data.view === "missing") {
      const r = await db.from("live_sale_evidence_orders").select("order_id").or("photo_status.eq.missing,video_status.in.(missing,failed)").order("created_at", { ascending: false }).limit(50);
      orderIds = ((r.data ?? []) as any[]).map((x) => x.order_id);
    } else if (data.view === "requests") {
      const r = await db.from("live_sale_video_deletion_requests").select("order_id").in("status", ["pending", "approved"]).order("requested_at", { ascending: false }).limit(50);
      orderIds = ((r.data ?? []) as any[]).map((x) => x.order_id);
    } else if (isId) {
      const [o, s, d] = await Promise.all([
        db.from("orders").select("id").eq("id", q).not("stream_id", "is", null),
        db.from("orders").select("id").eq("stream_id", q).order("created_at", { ascending: false }).limit(50),
        db.from("disputes").select("order_id").eq("id", q),
      ]);
      orderIds = [...((o.data ?? []) as any[]).map((x) => x.id), ...((s.data ?? []) as any[]).map((x) => x.id), ...((d.data ?? []) as any[]).map((x) => x.order_id).filter(Boolean)];
    } else {
      const term = q.replace(/[^a-zA-Z0-9_\-.]/g, "");
      if (term.length < 3) return { rows: [], error: "Type an order number, seller username, show ID or dispute ID." };
      const [byNumber, seller] = await Promise.all([
        db.from("orders").select("id").ilike("order_number", `%${term}%`).not("stream_id", "is", null).order("created_at", { ascending: false }).limit(30),
        db.from("profiles").select("id").ilike("username", term.replace(/^@/, "")).limit(1),
      ]);
      orderIds = ((byNumber.data ?? []) as any[]).map((x) => x.id);
      const sellerId = (seller.data as any[] | null)?.[0]?.id;
      if (sellerId) { const r = await db.from("orders").select("id").eq("seller_id", sellerId).not("stream_id", "is", null).order("created_at", { ascending: false }).limit(50); orderIds.push(...((r.data ?? []) as any[]).map((x) => x.id)); }
    }
    orderIds = [...new Set(orderIds)].slice(0, 60);
    await db.from("admin_action_log").insert({ admin_id: context.userId, action: "sale_evidence.search", target_table: "orders", reason: `${data.view} "${q.slice(0, 40)}" → ${orderIds.length} result(s)` });
    if (!orderIds.length) return { rows: [] };
    const [orders, sums] = await Promise.all([
      db.from("orders").select("id,order_number,title,created_at,seller_id,buyer_id,stream_id").in("id", orderIds).not("stream_id", "is", null).order("created_at", { ascending: false }),
      db.from("live_sale_evidence_orders").select("order_id,photo_status,video_status").in("order_id", orderIds),
    ]);
    const name = await usernames(db, ((orders.data ?? []) as any[]).flatMap((o) => [o.seller_id, o.buyer_id]));
    const rows: AdminEvidenceRow[] = [];
    for (const o of (orders.data ?? []) as any[]) {
      const s = ((sums.data ?? []) as any[]).find((x) => x.order_id === o.id);
      const cases = await db.rpc("live_evidence_cases", { _order_id: o.id });
      rows.push({ orderId: o.id, orderNumber: o.order_number ?? o.id.slice(0, 8), title: o.title ?? "Live sale", createdAt: o.created_at, seller: name(o.seller_id), buyer: name(o.buyer_id), streamId: o.stream_id,
        photoStatus: s?.photo_status ?? "none", videoStatus: s?.video_status ?? "none", caseCount: Array.isArray(cases.data) ? cases.data.length : 0 });
    }
    return { rows };
  });

const BUYER_FIELDS = ["amount", "shipping_amount", "tax_cents", "platform_fee_cents", "buyer_processing_fee_cents", "insurance_fee_cents", "final_charged_total_cents", "refunded_amount", "refunded_tax_cents"] as const;
const SELLER_FIELDS = ["commission_rate", "commission_amount", "seller_processing_fee_cents", "seller_payout_amount", "payout_paid_amount_cents"] as const;
const OWNER_FIELDS = ["label_cost_cents", "shipping_margin_cents"] as const;

/** One sale: evidence, case history, approvals, audit trail and the stored financial values (read-only, never recalculated). */
export const adminEvidenceDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<AdminEvidenceDetail> => {
    const tier = await staffTierOf(context.userId);
    const { evidenceDb: db } = await import("./saleEvidence.server");
    const { data: o } = await db.from("orders").select("*").eq("id", data.orderId).maybeSingle();
    if (!o || !o.stream_id) throw new Error("Live sale not found.");
    const [ev, cases, holds, reqs, audit, delivered] = await Promise.all([
      db.from("live_sale_evidence").select("*").eq("order_id", o.id).order("created_at"),
      db.rpc("live_evidence_cases", { _order_id: o.id }),
      db.from("live_sale_evidence_holds").select("*").eq("order_id", o.id).order("placed_at"),
      db.from("live_sale_video_deletion_requests").select("*").eq("order_id", o.id).order("requested_at", { ascending: false }),
      db.from("live_sale_evidence_audit").select("*").eq("order_id", o.id).order("created_at", { ascending: false }).limit(80),
      db.rpc("live_evidence_delivery_confirmed_at", { _order_id: o.id }),
    ]);
    const name = await usernames(db, [o.seller_id, o.buyer_id, ...((holds.data ?? []) as any[]).flatMap((h) => [h.placed_by, h.released_by]),
      ...((reqs.data ?? []) as any[]).flatMap((r) => [r.requested_by, r.first_approver, r.second_approver]), ...((audit.data ?? []) as any[]).map((a) => a.actor_id)]);
    const fields: string[] = [...BUYER_FIELDS, ...(tier === "owner" || tier === "admin" ? SELLER_FIELDS : []), ...(tier === "owner" ? OWNER_FIELDS : [])];
    const order: Record<string, string | number | null> = { id: o.id, order_number: o.order_number ?? null, title: o.title ?? null, created_at: o.created_at, seller: name(o.seller_id), buyer: name(o.buyer_id),
      stream_id: o.stream_id, payment_status: o.payment_status ?? null, paid_at: o.paid_at ?? null, refunded_at: o.refunded_at ?? null, shipping_status: o.shipping_status ?? null, legacy_photo: o.item_image_url ?? null };
    for (const f of fields) order[f] = o[f] == null ? null : Number(o[f]);
    await db.from("admin_action_log").insert({ admin_id: context.userId, action: "sale_evidence.open", target_table: "orders", target_id: o.id, reason: "opened live sale evidence" });
    return {
      tier, order,
      evidence: ((ev.data ?? []) as any[]).map((e) => ({ ...toItem(e), bytes: e.byte_size, verifiedAt: e.verified_at, failure: e.failure_reason, deletedAt: e.deleted_at, deletionMode: e.deletion_mode })),
      cases: Array.isArray(cases.data) ? cases.data : [],
      holds: ((holds.data ?? []) as any[]).map((h) => ({ id: h.id, type: h.hold_type, reason: h.reason, placedBy: name(h.placed_by) ?? "", placedAt: h.placed_at, releasedBy: name(h.released_by), releasedAt: h.released_at, releaseNote: h.release_note })),
      requests: ((reqs.data ?? []) as any[]).map((r) => ({ id: r.id, status: r.status, requestedBy: name(r.requested_by) ?? "", requestedAt: r.requested_at, justification: r.justification, caseCount: Array.isArray(r.case_references) ? r.case_references.length : 0,
        firstApprover: name(r.first_approver), firstAt: r.first_approved_at, firstNote: r.first_justification, secondApprover: name(r.second_approver), secondAt: r.second_approved_at, secondNote: r.second_justification,
        closingNote: r.closing_note, mine: r.requested_by === context.userId || r.first_approver === context.userId })),
      audit: ((audit.data ?? []) as any[]).map((a) => ({ at: a.created_at, actor: name(a.actor_id), action: a.action, details: JSON.stringify(a.details ?? {}).slice(0, 400) })),
      deliveryConfirmedAt: (delivered.data as string | null) ?? null,
    };
  });

const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("place_hold"), orderId: uuid, holdType: z.enum(["legal_hold", "preservation_request"]), text: z.string().min(10).max(1000) }),
  z.object({ type: z.literal("release_hold"), holdId: uuid, text: z.string().min(10).max(1000) }),
  z.object({ type: z.literal("request_deletion"), orderId: uuid, text: z.string().min(20).max(2000) }),
  z.object({ type: z.literal("approve_deletion"), requestId: uuid, text: z.string().min(20).max(2000) }),
  z.object({ type: z.literal("reject_deletion"), requestId: uuid, text: z.string().min(10).max(1000) }),
]);
export type EvidenceActionInput = z.infer<typeof Action>;
/** Owner/admin case actions. Runs as the signed-in person, so the database records exactly who acted and enforces the two-person rule. */
export const adminEvidenceAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Action.parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean; result?: string; error?: string }> => {
    const rpc = (context.supabase.rpc as any).bind(context.supabase);
    const r = data.type === "place_hold" ? await rpc("live_evidence_place_hold", { _order_id: data.orderId, _type: data.holdType, _reason: data.text })
      : data.type === "release_hold" ? await rpc("live_evidence_release_hold", { _hold_id: data.holdId, _note: data.text })
      : data.type === "request_deletion" ? await rpc("live_evidence_request_video_deletion", { _order_id: data.orderId, _justification: data.text })
      : data.type === "approve_deletion" ? await rpc("live_evidence_approve_video_deletion", { _request_id: data.requestId, _justification: data.text })
      : await rpc("live_evidence_reject_video_deletion", { _request_id: data.requestId, _note: data.text });
    if (r.error) return { ok: false, error: String(r.error.message ?? "That action was refused.") };
    return { ok: true, result: typeof r.data === "string" ? r.data : "done" };
  });
