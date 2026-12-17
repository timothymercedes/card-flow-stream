import { teamTestBackend } from "./teamTestEnvironment";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createClient } from "@supabase/supabase-js";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { associatedOrderStaff } from "./storageMedia.server";
import { evidenceViewer, sha256Hex } from "./saleEvidence.server";
import { captureProblem, matchTracking, MAX_SMART_SCAN_IMAGE_BYTES, pickShipment, scopedOwnerCanScan, SMART_SCAN_VERSION, smartScanError, trackingCandidates, type SmartScanInput } from "./smartScan";

const db = supabaseAdmin as any;
const BUCKET = "smart-scan-evidence";
function mediaCaller(request: Request) {
  const token = request.headers.get("authorization")?.slice(7) ?? "";
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  return createClient(process.env["SUPABASE_URL"]!, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); h.set("apikey", key); h.set("Authorization", `Bearer ${token}`); return fetch(input, { ...init, headers: h }); } } });
}
const scopedTestingOwnerCanScan = (userId: string, orderId: string) => teamTestBackend(process.env) && scopedOwnerCanScan(userId, orderId);

async function authorizedOrder(caller: any, userId: string, orderId: string | null, code: string | null): Promise<any> {
  const active = await caller.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("Sign in again to continue.");
  if (orderId && scopedTestingOwnerCanScan(userId, orderId)) {
    const owner = await caller.rpc("has_role", { _user_id: userId, _role: "owner" });
    if (owner.error || owner.data !== true) throw new Error("Owner access required.");
    await assertStaffCodeUnlocked(caller);
  }
  const cols = "id,seller_id,buyer_id,order_group_id,tracking_number,payment_status,status,prep_status,first_scan_at,carrier_delivered_at";
  if (orderId) {
    const found = await db.from("orders").select(cols).eq("id", orderId).maybeSingle();
    if (found.error || !found.data) throw new Error("unauthorized_shipment");
    const order = found.data;
    if (order.seller_id !== userId && !scopedTestingOwnerCanScan(userId, order.id)) throw new Error("unauthorized_shipment");
    return order;
  }
  const candidates = code ? trackingCandidates(code) : [];
  if (!candidates.length) throw new Error("unauthorized_shipment");
  // Only the caller's own shipments are searched; two possible shipments are refused, never guessed.
  const found = await db.from("orders").select(cols).in("tracking_number", candidates).eq("seller_id", userId).limit(20);
  if (found.error) throw new Error("unauthorized_shipment");
  const picked = pickShipment(found.data ?? [], code ?? "");
  if ("error" in picked) throw new Error(picked.error === "ambiguous" ? "ambiguous_shipment" : "unauthorized_shipment");
  return picked.order;
}

function jpeg(dataUrl: string): Uint8Array {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error("JPEG capture required");
  const binary = atob(match[1]!);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (bytes.length < 4 || bytes.length > MAX_SMART_SCAN_IMAGE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw new Error("Invalid JPEG capture");
  return bytes;
}

async function store(path: string, bytes: Uint8Array, sha: string) {
  const bucket = db.storage.from(BUCKET);
  const up = await bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  const existed = !!up.error && /exist|duplicate/i.test(up.error.message);
  if (up.error && !existed) throw new Error("storage_failed");
  const back = await bucket.download(path);
  const stored = back.data ? new Uint8Array(await back.data.arrayBuffer()) : null;
  if (!stored || await sha256Hex(stored) !== sha) throw new Error("readback_failed");
  return !existed;
}

export async function completeSmartScan(caller: any, userId: string, input: SmartScanInput) {
  let order: any = null;
  const raw = input.captureMode === "tracked" && input.code ? input.code : null;
  let code: string | null = null;
  try {
    const problem = captureProblem({ ...input, code: raw });
    if (problem) throw new Error(problem);
    order = await authorizedOrder(caller, userId, input.orderId, raw);
    // The database compares the saved tracking number; the raw decode (with any USPS routing prefix) is only hashed.
    if (raw) { code = matchTracking(raw, order.tracking_number); if (!code) throw new Error("wrong_or_unauthorized_barcode"); }
    const original = jpeg(input.original), derivative = jpeg(input.derivative);
    const [originalSha256, derivativeSha256, barcodeSha256] = await Promise.all([sha256Hex(original), sha256Hex(derivative), raw ? sha256Hex(new TextEncoder().encode(raw)) : Promise.resolve(null)]);
    if (originalSha256 === derivativeSha256) throw new Error("redaction_failed");
    const originalPath = `${order.seller_id}/${input.evidenceId}/original/${input.evidenceId}.jpg`;
    const derivativePath = `${order.seller_id}/${input.evidenceId}/buyer/${input.evidenceId}.jpg`;
    await store(originalPath, original, originalSha256);
    try {
      await store(derivativePath, derivative, derivativeSha256);
      const result = await db.rpc("smart_scan_complete", {
        _id: input.evidenceId, _actor: userId, _order_id: order.id, _code: code, _capture_mode: input.captureMode,
        _original_path: originalPath, _derivative_path: derivativePath, _original_sha256: originalSha256, _derivative_sha256: derivativeSha256,
        _barcode_sha256: barcodeSha256, _quality: input.quality, _redaction: input.redaction,
      });
      if (result.error || !result.data?.ok) throw new Error(result.error?.message ?? "verification_refused");
      return result.data;
    } catch (error) {
      // Only unlinked staging files are removed; verified evidence is immutable to sellers.
      const linked = await db.from("smart_scan_shipments").select("id").eq("id", input.evidenceId).maybeSingle();
      if (!linked.data) await db.storage.from(BUCKET).remove([`${order.seller_id}/${input.evidenceId}/original/${input.evidenceId}.jpg`, `${order.seller_id}/${input.evidenceId}/buyer/${input.evidenceId}.jpg`]);
      throw error;
    }
  } catch (error) {
    const digest = raw ? await sha256Hex(new TextEncoder().encode(raw)) : null;
    await Promise.resolve(db.rpc("smart_scan_record_rejection", { _actor: userId, _order_id: order?.id ?? null, _code_sha256: digest, _reason: "capture_refused" })).catch(() => undefined);
    throw new Error(smartScanError(error));
  }
}

/**
 * Live pre-check before any photo is uploaded: does this decode belong to a shipment the caller may prepare?
 * Answers only for the caller's own orders (or the Owner's single authorized test order) and never reveals others.
 */
export async function matchSmartScanBarcode(caller: any, userId: string, orderId: string | null, raw: string) {
  try {
    const order = await authorizedOrder(caller, userId, orderId, raw);
    const tracking = matchTracking(raw, order.tracking_number);
    if (!tracking) return { ok: false as const, reason: "This barcode does not match the label saved for this shipment. Scan the current label for this order." };
    if (order.payment_status !== "paid" || ["cancelled", "refunded"].includes(order.status)) return { ok: false as const, reason: "This order is closed or its label was voided. Use the current replacement label." };
    if (order.first_scan_at || order.carrier_delivered_at || ["shipped", "delivered"].includes(order.prep_status)) return { ok: false as const, reason: "This package is already with the carrier. No new preparation evidence is needed." };
    return { ok: true as const, orderId: order.id as string, trackingTail: tracking.slice(-4) };
  } catch (error) {
    const text = error instanceof Error ? error.message : "";
    if (/sign in|owner access|authorization code/i.test(text)) return { ok: false as const, reason: text };
    if (/ambiguous/.test(text)) return { ok: false as const, reason: smartScanError(error) };
    return { ok: false as const, reason: "This barcode does not match a shipment you are authorized to prepare." };
  }
}

export type SmartScanView = { id: string; orderIds: string[]; reference: string; verifiedAt: string; status: string; captureMode: string; canOriginal: boolean; canDerivative: boolean };
export async function listSmartScan(caller: any, userId: string, orderIds: string[]): Promise<SmartScanView[]> {
  if (!orderIds.length) return [];
  const active = await caller.rpc("security_actor_active");
  if (active.error || active.data !== true) return [];
  const orders = await db.from("orders").select("id,buyer_id,seller_id").in("id", orderIds);
  let ownerScope = false;
  if (orderIds.some(id => scopedTestingOwnerCanScan(userId, id))) {
    const owner = await caller.rpc("has_role", { _user_id: userId, _role: "owner" });
    if (!owner.error && owner.data === true) { try { await assertStaffCodeUnlocked(caller); ownerScope = true; } catch { /* No scoped preview access while locked. */ } }
  }
  const mine = (orders.data ?? []).filter((o: any) => o.buyer_id === userId || o.seller_id === userId || (ownerScope && scopedTestingOwnerCanScan(userId, o.id)));
  if (!mine.length) return [];
  const links = await db.from("smart_scan_orders").select("shipment_id,order_id").in("order_id", mine.map((o: any) => o.id));
  const ids = [...new Set((links.data ?? []).map((l: any) => l.shipment_id))];
  if (!ids.length) return [];
  const shipments = await db.from("smart_scan_shipments").select("id,seller_id,buyer_id,shipment_reference,verified_at,status,capture_mode").in("id", ids).order("verified_at", { ascending: false });
  return (shipments.data ?? []).map((s: any) => {
    const linked = (links.data ?? []).filter((l: any) => l.shipment_id === s.id).map((l: any) => l.order_id);
    const seller = s.seller_id === userId || (ownerScope && linked.length === 1 && scopedTestingOwnerCanScan(userId, linked[0]));
    const buyer = s.buyer_id === userId && s.status === "verified";
    return { id: s.id, orderIds: linked, reference: s.shipment_reference, verifiedAt: s.verified_at, status: s.status, captureMode: s.capture_mode, canOriginal: seller, canDerivative: seller || buyer };
  }).filter((s: SmartScanView) => s.canOriginal || s.canDerivative);
}

export async function releaseSmartScanMedia(request: Request, evidenceId: string, version: string) {
  const userId = await evidenceViewer(request);
  if (!userId || !/^[0-9a-f-]{36}$/i.test(evidenceId) || !["original", "derivative", "package"].includes(version)) return null;
  const found = await db.from("smart_scan_shipments").select("id,seller_id,buyer_id,status,original_path,derivative_path,package_photo").eq("id", evidenceId).maybeSingle();
  const row = found.data;
  if (!row) return null;
  const links = await db.from("smart_scan_orders").select("order_id").eq("shipment_id", evidenceId);
  const orderIds = (links.data ?? []).map((l: any) => l.order_id);
  let scopedOwner = false;
  if (orderIds.length === 1 && scopedTestingOwnerCanScan(userId, orderIds[0])) {
    const owner = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner").maybeSingle();
    scopedOwner = !owner.error && owner.data?.role === "owner";
    if (scopedOwner) { try { await assertStaffCodeUnlocked(mediaCaller(request)); } catch { return null; } }
  }
  const seller = row.seller_id === userId || scopedOwner;
  let allowed = version !== "original" && row.status === "verified" && row.buyer_id === userId;
  if (seller) allowed = true;
  if (!allowed && version === "original" && orderIds.length) {
    const roles = await db.from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin", "moderator", "support"]);
    if (roles.data?.length) {
      const caller = mediaCaller(request);
      await assertStaffCodeUnlocked(caller);
      for (const id of orderIds) if (await associatedOrderStaff(db, userId, id)) { allowed = true; break; }
    }
  }
  if (!allowed) return null;
  const path = version === "original" ? row.original_path : version === "package" ? row.package_photo?.buyerPath : row.package_photo?.buyerPath ?? row.derivative_path;
  if (!path) return null;
  const file = await db.storage.from(BUCKET).download(path);
  if (file.error || !file.data) return null;
  if (version === "original" && !seller) {
    const audit = await db.from("admin_action_log").insert({ admin_id: userId, action: "smart_scan.original_viewed", target_table: "smart_scan_shipments", target_id: evidenceId, reason: "Authorized dispute evidence review" });
    if (audit.error) return null;
  }
  return file.data as Blob;
}

/** Before the camera opens: is this server on the same scanner version, and may the caller scan for this order? */
export async function smartScanPreflight(caller: any, userId: string, orderId: string | null) {
  try {
    const active = await caller.rpc("security_actor_active");
    if (active.error || active.data !== true) return { version: SMART_SCAN_VERSION, ready: false, reason: "Sign in again to continue." };
    if (orderId) await authorizedOrder(caller, userId, orderId, null);
    return { version: SMART_SCAN_VERSION, ready: true, reason: null };
  } catch (error) {
    const text = error instanceof Error ? error.message : "";
    return { version: SMART_SCAN_VERSION, ready: false, reason: /sign in|owner access|authorization code|staff code/i.test(text) ? text : "This account cannot prepare this shipment." };
  }
}

export type SmartScanDiagnostics = {
  orderId: string | null; clientVersion: string; userAgent: string; camera: string; resolution: string; decoder: string;
  frames: number; avgFrameMs: number; reads: number; lastFormat: string; lastLength: number; stillAttempts: number; outcome: string; cameraError: string;
};
/** Privacy-safe device facts only (no images, addresses or barcode values), at most 60 rows per person per hour. */
export async function recordSmartScanDiagnostics(userId: string, d: SmartScanDiagnostics) {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const recent = await db.from("smart_scan_diagnostics").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", since);
  if ((recent.count ?? 0) >= 60) return { ok: false };
  const ins = await db.from("smart_scan_diagnostics").insert({
    user_id: userId, order_id: d.orderId, client_version: d.clientVersion, server_version: SMART_SCAN_VERSION, user_agent: d.userAgent,
    camera: d.camera, resolution: d.resolution, decoder: d.decoder, frames: d.frames, avg_frame_ms: d.avgFrameMs, reads: d.reads,
    last_format: d.lastFormat, last_length: d.lastLength, still_attempts: d.stillAttempts, outcome: d.outcome, camera_error: d.cameraError,
  });
  if (ins.error) console.error("smart scan diagnostics insert failed", ins.error.message);
  return { ok: !ins.error };
}

/** Adds one separately captured photo; the original label evidence and order state never change. */
export async function attachPackagePhoto(caller: any, userId: string, input: import('./packagePhoto').PackagePhotoInput) {
  const active = await caller.rpc('security_actor_active');
  if (active.error || active.data !== true) throw new Error('Sign in again to continue.');
  const found = await db.from('smart_scan_shipments').select('id,seller_id,status,package_photo').eq('id',input.evidenceId).maybeSingle();
  const row = found.data;
  if (!row || row.seller_id !== userId || row.status !== 'verified') throw new Error('Only this shipment’s seller can add a package photo.');
  if (row.package_photo) return { ok: true, already: true };
  const { maskPackagePixels } = await import('./packagePhoto');
  const jpegCodec = await import('jpeg-js');
  const original = jpeg(input.original), stamped = jpeg(input.stamped);
  const image = jpegCodec.decode(original, {useTArray:true, maxResolutionInMP:2, maxMemoryUsageInMB:32});
  const footer = jpegCodec.decode(stamped, {useTArray:true, maxResolutionInMP:3, maxMemoryUsageInMB:32});
  if (image.width > 1200 || image.height > 1200 || Math.min(image.width,image.height)<360 || footer.width !== image.width || footer.height !== image.height+80) throw new Error('Retake a clear whole-package photo.');
  maskPackagePixels(image.data,image.width,image.height,input.regions);
  // Rebuild from the original, not an untrusted preview; take only the separate stamp strip.
  const pixels = new Uint8Array(image.width*footer.height*4);
  pixels.set(image.data); pixels.set(footer.data.subarray(image.data.length),image.data.length);
  const buyer = new Uint8Array(jpegCodec.encode({data:pixels,width:image.width,height:footer.height},85).data);
  const originalSha256=await sha256Hex(original), buyerSha256=await sha256Hex(buyer);
  const uploadId = crypto.randomUUID();
  const prefix = `${userId}/${input.evidenceId}/package/${uploadId}`;
  const originalPath=`${prefix}/original-${originalSha256}.jpg`, buyerPath=`${prefix}/buyer-${buyerSha256}.jpg`;
  const staged: string[] = [];
  // Unique upload namespace means cleanup can never remove another in-flight request's files.
  async function cleanup() {
    const linked = await db.from('smart_scan_shipments').select('package_photo').eq('id',input.evidenceId).maybeSingle();
    if (linked.error) return; // Uncertain commit: retain for reconciliation, never erase evidence.
    const winner = linked.data?.package_photo;
    const unlinked = staged.filter(path => path !== winner?.originalPath && path !== winner?.buyerPath);
    if (unlinked.length) await db.storage.from(BUCKET).remove(unlinked);
  }
  let rpcStarted = false, rpcSettled = false;
  try {
    staged.push(originalPath); await store(originalPath,original,originalSha256);
    staged.push(buyerPath); await store(buyerPath,buyer,buyerSha256);
    rpcStarted = true;
    const saved = await db.rpc('smart_scan_attach_package_photo',{_id:input.evidenceId,_actor:userId,_photo:{uploadId,originalPath,buyerPath,originalSha256,buyerSha256,regions:input.regions,privacyConfirmed:true}});
    rpcSettled = !saved.error || /^[0-9A-Z]{5}$/.test(saved.error.code ?? '');
    if (saved.error) throw new Error('Package photo was not attached. The label scan is preserved. Retry before carrier drop-off.');
    if (saved.data!==true) await cleanup();
    return {ok:true,already:saved.data!==true};
  } catch (error) { if (!rpcStarted || rpcSettled) await cleanup().catch(() => undefined); throw error; }
}
