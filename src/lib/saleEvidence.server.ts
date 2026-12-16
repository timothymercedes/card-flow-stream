import { associatedOrderStaff } from './storageMedia.server';
/**
 * Live Sale evidence — server only. Evidence lives in the private "sale-evidence" bucket with no
 * browser access: bytes are stored, read back and released only here, after checking who is asking.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, sniffEvidenceFile, type CaptureSource, type EvidenceKind } from "./saleEvidence";

export const EVIDENCE_BUCKET = "sale-evidence";
const db = supabaseAdmin as any;

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verifies the bearer token with the auth server. Missing or invalid → null (treated as a guest). */
export async function evidenceViewer(request: Request): Promise<string | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || token.startsWith("sb_")) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if(error||!data.user)return null;
  const {createClient}=await import('@supabase/supabase-js');
  const caller=createClient(process.env['SUPABASE_URL']!,process.env['SUPABASE_PUBLISHABLE_KEY']!,{auth:{persistSession:false},global:{headers:{Authorization:`Bearer ${token}`}}});
  const active=await caller.rpc('security_actor_active');
  return active.error||active.data!==true?null:data.user.id;
}

export type StoreInput = { sellerId: string; orderId: string; kind: EvidenceKind; source: CaptureSource; bytes: Uint8Array; capturedAt: string; durationMs: number | null; flags: string[] };
export type StoreResult = { ok: true; id: string; status: string; sha256: string } | { ok: false; reason: string };

/** Store → read back → compare → link to the order. Evidence is recorded only if every step passes. */
export async function storeEvidence(i: StoreInput): Promise<StoreResult> {
  if (i.bytes.length > (i.kind === "photo" ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES)) return { ok: false, reason: "too_large" };
  const file = sniffEvidenceFile(i.bytes);
  if (!file || file.kind !== i.kind) return { ok: false, reason: "bad_file" };
  const { data: order } = await db.from("orders").select("id,seller_id,stream_id").eq("id", i.orderId).maybeSingle();
  if (!order) return { ok: false, reason: "order_not_found" };
  if (order.seller_id !== i.sellerId) return { ok: false, reason: "not_order_seller" };
  if (!order.stream_id) return { ok: false, reason: "not_live_sale" };

  const sha = await sha256Hex(i.bytes);
  const path = `${i.sellerId}/${i.orderId}/${sha.slice(0, 40)}.${file.ext}`;
  const bucket = supabaseAdmin.storage.from(EVIDENCE_BUCKET);
  const up = await bucket.upload(path, i.bytes, { contentType: file.contentType, upsert: false });
  const existed = !!up.error && /exist|duplicate/i.test(up.error.message);
  if (up.error && !existed) { console.error("sale evidence upload", up.error.message); return { ok: false, reason: "storage_failed" }; }

  const back = await bucket.download(path);
  const stored = back.data ? new Uint8Array(await back.data.arrayBuffer()) : null;
  if (!stored || stored.length !== i.bytes.length || (await sha256Hex(stored)) !== sha) {
    if (!existed) await bucket.remove([path]);
    return { ok: false, reason: "readback_failed" };
  }
  const { data, error } = await db.rpc("live_evidence_record", {
    _order_id: i.orderId, _seller: i.sellerId, _kind: i.kind, _source: i.source, _path: path, _content_type: file.contentType,
    _bytes: i.bytes.length, _sha256: sha, _captured_at: i.capturedAt, _duration_ms: i.durationMs, _flags: i.flags,
  });
  if (error || !data?.ok) {
    if (error) console.error("live_evidence_record", error.message);
    if (!existed) await bucket.remove([path]);
    return { ok: false, reason: data?.reason ?? "storage_failed" };
  }
  return { ok: true, id: data.id, status: data.status, sha256: sha };
}

export type ReleasedFile = { data: Blob; contentType: string };
/** Re-checks the caller on every request. Guests, strangers and other sellers get nothing. */
export async function releaseEvidence(viewerId: string | null, evidenceId: string): Promise<ReleasedFile | null> {
  if (!viewerId || !/^[0-9a-f-]{36}$/i.test(evidenceId)) return null;
  const { data: e } = await db.from("live_sale_evidence").select("id,order_id,kind,status,object_path,content_type").eq("id", evidenceId).maybeSingle();
  if (!e?.object_path) return null;
  const { data: role } = await db.rpc("live_evidence_viewer_role", { _order_id: e.order_id, _viewer: viewerId });
  if (!role || (role === "staff" && !await associatedOrderStaff(db,viewerId,e.order_id))) return null;
  // Buyers see only fully verified evidence; a stored-but-unchecked video is visible to its seller (for the playback check) and staff.
  if (!(e.status === "verified" || (e.status === "stored" && role !== "buyer"))) return null;
  const file = await supabaseAdmin.storage.from(EVIDENCE_BUCKET).download(e.object_path);
  if (file.error || !file.data) return null;
  const fresh=await db.rpc("live_evidence_viewer_role",{_order_id:e.order_id,_viewer:viewerId});
  if(fresh.error||fresh.data!==role)return null;
  if (role === "staff") { if(!await associatedOrderStaff(db,viewerId,e.order_id))return null;
    const audit=await db.from("live_sale_evidence_audit").insert({ order_id: e.order_id, evidence_id: e.id, actor_id: viewerId, action: "staff_viewed", details: { kind: e.kind } });if(audit.error)return null; }
  return { data: file.data, contentType: e.content_type ?? (e.kind === "video" ? "video/mp4" : "image/jpeg") };
}

export type RetentionReport = { flaggedMissing: number; checked: number; deleted: number; refused: { evidenceId: string; reason: string }[]; retry: number };
/** Hourly worker: flags missing evidence, then removes only video files that pass the database's own re-check. */
export async function runEvidenceRetention(limit = 50): Promise<RetentionReport> {
  const report: RetentionReport = { flaggedMissing: 0, checked: 0, deleted: 0, refused: [], retry: 0 };
  const sweep = await db.rpc("live_evidence_sweep_missing");
  report.flaggedMissing = Number(sweep.data ?? 0);
  const { data: due, error } = await db.rpc("live_evidence_retention_candidates", { _limit: limit });
  if (error) throw new Error(error.message);
  for (const c of (due ?? []) as { evidence_id: string; mode: string; request_id: string | null }[]) {
    report.checked++;
    const { data: claim } = await db.rpc("live_evidence_claim_video_deletion", { _evidence_id: c.evidence_id, _mode: c.mode, _request_id: c.request_id });
    if (!claim?.ok) { report.refused.push({ evidenceId: c.evidence_id, reason: claim?.reason ?? "check_failed" }); continue; }
    const path = String(claim.path ?? "");
    if (!/\.(mp4|webm)$/.test(path)) { report.refused.push({ evidenceId: c.evidence_id, reason: "not_a_video_file" }); continue; }
    const removed = await supabaseAdmin.storage.from(EVIDENCE_BUCKET).remove([path]);
    if (removed.error) { report.retry++; continue; }
    const done = await db.rpc("live_evidence_finish_video_deletion", { _evidence_id: c.evidence_id });
    if (done.data?.ok) report.deleted++; else report.retry++;
  }
  return report;
}

export async function staffRoles(userId: string): Promise<string[]> {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  return ((data ?? []) as { role: string }[]).map((r) => r.role).filter((r) => ["owner", "admin", "moderator", "support"].includes(r));
}
export const evidenceDb = db;
