// Local Pickup safety selfie: one fresh camera photo per person per confirmed appointment, taken inside PullBid Live.
// It is a transaction safety record, not an ID check: government ID is verified once (pickup_identity_valid) and is
// never asked for again here, and no Stripe Identity session is created. Photos are private (server-only bucket),
// kept 30 days, and kept longer only while an open dispute, case or staff hold covers the order.
type Db = any;
export const SELFIE_BUCKET = "pickup-safety-selfies";
export const SELFIE_RETENTION_DAYS = 30;
const MAX_BYTES = 2_500_000;
const ENDED = new Set(["closed", "resolved", "dismissed", "rejected", "cancelled", "canceled", "withdrawn", "resolved_refund", "resolved_rebook", "resolved_partial"]);

/** Decodes a data:image/jpeg capture and checks the JPEG magic bytes; anything else is refused. */
export function decodeSelfie(dataUrl: string): Uint8Array | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const bytes = Uint8Array.from(Buffer.from(m[1]!, "base64"));
  if (bytes.length < 2000 || bytes.length > MAX_BYTES) return null;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  return bytes;
}

export type SelfieResult = { ok: true; capturedAt: string } | { ok: false; error: string };

export async function recordSelfie(db: Db, p: { orderId: string; userId: string; image: string }): Promise<SelfieResult> {
  const o = await db.from("orders").select("buyer_id,seller_id").eq("id", p.orderId).maybeSingle();
  if (!o.data || ![o.data.buyer_id, o.data.seller_id].includes(p.userId)) return { ok: false, error: "Order not found." };
  const details = await db.from("order_pickup_details").select("cancelled_at,hold_reason").eq("order_id", p.orderId).maybeSingle();
  if (details.error || !details.data || details.data.cancelled_at || details.data.hold_reason) return { ok: false, error: "This pickup is closed or paused for review." };
  const a = await db.from("order_pickup_appointments").select("id").eq("order_id", p.orderId).eq("status", "confirmed").maybeSingle();
  if (!a.data?.id) return { ok: false, error: "Agree on an appointment first." };
  const idOk = await db.rpc("pickup_identity_valid", { _user: p.userId });
  if (idOk.data !== true) return { ok: false, error: "Your one-time ID check isn't complete or has expired." };
  const bytes = decodeSelfie(p.image);
  if (!bytes) return { ok: false, error: "That photo couldn't be used. Please take it again." };
  const path = `${p.orderId}/${a.data.id}/${p.userId}-${Date.now()}.jpg`;
  const up = await db.storage.from(SELFIE_BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (up.error) { console.error("[pickup-selfie] upload", up.error.message); return { ok: false, error: "The selfie couldn't be saved. Please try again." }; }
  const capturedAt = new Date().toISOString();
  const prev = await db.from("pickup_safety_selfies").select("storage_path").eq("appointment_id", a.data.id).eq("user_id", p.userId).maybeSingle();
  const row = await db.from("pickup_safety_selfies").upsert({
    order_id: p.orderId, appointment_id: a.data.id, user_id: p.userId, storage_path: path, captured_at: capturedAt,
    delete_after: new Date(Date.now() + SELFIE_RETENTION_DAYS * 86_400_000).toISOString(), deleted_at: null,
  }, { onConflict: "appointment_id,user_id" }).select("id").single();
  if (row.error) { console.error("[pickup-selfie] row", row.error.message); await db.storage.from(SELFIE_BUCKET).remove([path]); return { ok: false, error: "The selfie couldn't be saved. Please try again." }; }
  if (prev.data?.storage_path && prev.data.storage_path !== path) await db.storage.from(SELFIE_BUCKET).remove([prev.data.storage_path]);
  const rec = await db.rpc("pickup_record_liveness", { _order_id: p.orderId, _user: p.userId, _provider: "pullbid_safety_selfie", _reference: row.data.id });
  if (rec.error) { console.error("[pickup-selfie] record", rec.error.message); return { ok: false, error: "The selfie was saved but the pickup couldn't update. Please try again." }; }
  return { ok: true, capturedAt };
}

/** Deletes selfies past 30 days unless a staff hold or an open dispute/pickup case covers the order. */
export async function purgeExpiredSelfies(db: Db, now = new Date()): Promise<{ deleted: number; kept: number }> {
  const due = await db.from("pickup_safety_selfies").select("id,order_id,storage_path,legal_hold").is("deleted_at", null).lte("delete_after", now.toISOString()).limit(200);
  if (due.error || !due.data?.length) return { deleted: 0, kept: 0 };
  const orders = [...new Set(due.data.map((r: any) => r.order_id))];
  const [cases, disputes] = await Promise.all([
    db.from("order_pickup_cases").select("order_id,status").in("order_id", orders),
    db.from("disputes").select("order_id,status").in("order_id", orders),
  ]);
  if (cases.error || disputes.error) return { deleted: 0, kept: due.data.length }; // unsure: keep everything
  const open = new Set([...(cases.data ?? []), ...(disputes.data ?? [])].filter((c: any) => !ENDED.has(String(c.status))).map((c: any) => c.order_id));
  let deleted = 0, kept = 0;
  for (const r of due.data) {
    if (r.legal_hold || open.has(r.order_id)) { kept++; continue; }
    const rm = await db.storage.from(SELFIE_BUCKET).remove([r.storage_path]);
    if (rm.error) { kept++; continue; }
    await db.from("pickup_safety_selfies").update({ deleted_at: now.toISOString() }).eq("id", r.id);
    deleted++;
  }
  return { deleted, kept };
}

/** Safety staff (owner/admin/moderator) view of one order's selfies; every view is logged first. */
export async function staffViewSelfies(db: Db, staffId: string, orderId: string, reason: string) {
  const roles = await db.from("user_roles").select("role").eq("user_id", staffId).in("role", ["owner", "admin", "moderator"]);
  if (roles.error || !roles.data?.length) throw new Error("forbidden");
  const rows = await db.from("pickup_safety_selfies").select("id,user_id,appointment_id,captured_at,delete_after,legal_hold,storage_path").eq("order_id", orderId).is("deleted_at", null);
  if (rows.error) throw new Error("unavailable");
  const out = [];
  for (const r of rows.data ?? []) {
    const log = await db.from("pickup_selfie_access_log").insert({ selfie_id: r.id, staff_id: staffId, reason });
    if (log.error) throw new Error("audit log unavailable");
    const file = await db.storage.from(SELFIE_BUCKET).download(r.storage_path);
    const image = file.data ? `data:image/jpeg;base64,${Buffer.from(await file.data.arrayBuffer()).toString("base64")}` : null;
    out.push({ id: r.id, userId: r.user_id, appointmentId: r.appointment_id, capturedAt: r.captured_at, deleteAfter: r.delete_after, legalHold: r.legal_hold, image });
  }
  return out;
}
