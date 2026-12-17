import { z } from "zod";

export const SMART_SCAN_TEST_ORDER = "d8e9c074-4524-4638-bb88-5cd986f56853";
export const SMART_SCAN_TEST_OWNER = "2971e94f-0230-4fab-9149-359342e25f6f";
export const MAX_SMART_SCAN_IMAGE_BYTES = 8 * 1024 * 1024;
/** Shown on the scanner and returned by the server, so a phone running an outdated page is told to reload. */
export const SMART_SCAN_VERSION = "2026.12.14-c";

export const redactionRegion = z.object({
  x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  width: z.number().positive().max(1), height: z.number().positive().max(1),
}).strict();
export const captureQuality = z.object({
  width: z.number().int().min(640), height: z.number().int().min(360),
  brightness: z.number().min(0).max(255), contrast: z.number().min(0), sharpness: z.number().min(0),
  clear: z.boolean(), labelInFrame: z.literal(true),
  decoder: z.enum(["native", "zxing", "photo_only"]),
  source: z.enum(["live", "still"]).optional(),
}).strict();
export const smartScanInput = z.object({
  evidenceId: z.string().uuid(), orderId: z.string().uuid().nullable(),
  code: z.string().trim().max(100).nullable(), captureMode: z.enum(["tracked", "untracked"]),
  original: z.string().startsWith("data:image/jpeg;base64,").max(12_000_000),
  derivative: z.string().startsWith("data:image/jpeg;base64,").max(12_000_000),
  quality: captureQuality,
  redaction: z.object({
    complete: z.literal(true), regions: z.array(redactionRegion).min(1).max(8), stamped: z.literal(true), locationMetadataStripped: z.literal(true),
    method: z.literal("full_frame_mosaic"), residualDetail: z.number().min(0),
  }).strict(),
}).strict();
export type SmartScanInput = z.infer<typeof smartScanInput>;
export type CaptureQuality = z.infer<typeof captureQuality>;
export type RedactionRegion = z.infer<typeof redactionRegion>;

export function normalizeBarcode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

/** Buyer copies are mosaicked edge to edge; any block with more variation than this fails closed. */
export const MAX_REDACTION_RESIDUAL = 1.5;
/** Mosaic blocks across the buyer copy: coarse enough that no label text, address or barcode survives. */
export const REDACTION_MOSAIC_COLUMNS = 18;

const GS = String.fromCharCode(29);
/**
 * Tracking numbers a decoded shipping barcode can stand for. USPS IMpb labels are GS1-128: they carry
 * "420" + destination ZIP (5 or 9 digits), an FNC1 separator, then the tracking number. Decoders return
 * that separator as ASCII 29, drop it entirely, or prefix a "]C1" symbology marker; all three are handled.
 */
export function trackingCandidates(raw: string): string[] {
  let text = raw.replace(/^\][A-Za-z][0-9]/, "").replace(/\u00f1|<GS>|\{GS\}|\[GS\]/gi, GS).trim();
  text = text.replace(/^\u001d+/, "");
  const out = new Set<string>();
  const clean = (v: string) => normalizeBarcode(v).replace(/[^A-Z0-9]/g, "");
  const whole = clean(text);
  if (whole.length >= 6) out.add(whole);
  const parts = text.split(GS).map(clean).filter(Boolean);
  if (parts.length > 1 && /^420\d{5}(\d{4})?$/.test(parts[0]!)) for (const p of parts.slice(1)) if (p.length >= 10) out.add(p);
  if (/^420\d+$/.test(whole)) {
    for (const zip of [5, 9]) {
      const rest = whole.slice(3 + zip);
      if (/^9\d{19,33}$/.test(rest)) out.add(rest);
    }
  } else if (/^\d{32,34}$/.test(whole)) {
    // FedEx 1D label barcodes (32–34 digits) end with the 12- or 15-digit tracking number.
    out.add(whole.slice(-12)); out.add(whole.slice(-15));
  } else if (/^96\d{20}$/.test(whole)) {
    // FedEx Ground "96" barcode: the last 15 digits are the tracking number.
    out.add(whole.slice(-15));
  }
  return [...out];
}

/** The saved tracking number this live decode matches, or null. Never guesses a partial or fuzzy match. */
export function matchTracking(raw: string, expected: string | null | undefined): string | null {
  if (!expected) return null;
  const want = normalizeBarcode(expected).replace(/[^A-Z0-9]/g, "");
  return want.length >= 6 && trackingCandidates(raw).includes(want) ? want : null;
}

export type ShipmentRow = { id: string; tracking_number: string | null; seller_id: string; buyer_id: string | null; order_group_id?: string | null };
/**
 * Picks the one stored shipment a decode belongs to. Every candidate must match a saved tracking number exactly;
 * a decode matching two different tracking numbers, or one tracking number on orders that are not one combined
 * shipment (same group, seller and buyer), is ambiguous and refused instead of guessed.
 */
export function pickShipment<T extends ShipmentRow>(rows: T[], raw: string): { order: T; tracking: string } | { error: "unmatched" | "ambiguous" } {
  const hits = rows.map(r => ({ r, t: matchTracking(raw, r.tracking_number) })).filter((h): h is { r: T; t: string } => !!h.t);
  if (!hits.length) return { error: "unmatched" };
  if (new Set(hits.map(h => h.t)).size > 1) return { error: "ambiguous" };
  const first = hits[0]!;
  if (hits.length > 1) {
    const g = first.r.order_group_id;
    if (!g || hits.some(h => h.r.order_group_id !== g || h.r.seller_id !== first.r.seller_id || h.r.buyer_id !== first.r.buyer_id)) return { error: "ambiguous" };
  }
  return { order: first.r, tracking: first.t };
}

/** "••••3573": the only part of a tracking number shown on screen or kept in diagnostics. */
export function maskedTail(raw: string): string {
  const c = trackingCandidates(raw);
  const tail = (c[c.length - 1] ?? "").slice(-4);
  return tail ? `••••${tail}` : "—";
}

/** Skip 2D postage/indicia codes and links: only reads that could be a carrier tracking number go to the server. */
export function looksLikeTracking(raw: string): boolean {
  return trackingCandidates(raw).some(c => c.length >= 8 && c.length <= 34);
}

/** Short, non-sensitive description of a decode for on-screen diagnostics (never the full tracking number). */
export function describeDecode(raw: string): string {
  return `${barcodeKind(raw)} · ${raw.replace(/[^\x20-\x7e]/g, "").length} chars · ends ${maskedTail(raw).replace("••••", "") || "—"}`;
}

/** Carrier family of a decode, from its structure only (for diagnostics). */
export function barcodeKind(raw: string): string {
  const whole = normalizeBarcode(raw.replace(/^\][A-Za-z][0-9]/, "")).replace(/[^A-Z0-9]/g, "");
  if (/^\]C1|\u001d/.test(raw) || /^420\d{5}(\d{4})?9\d{19,33}$/.test(whole)) return "GS1-128 (USPS IMpb)";
  if (/^1Z[0-9A-Z]{16}$/.test(whole)) return "UPS";
  if (/^\d{32,34}$/.test(whole) || /^96\d{20}$/.test(whole)) return "FedEx";
  if (/^9\d{19,25}$/.test(whole)) return "USPS";
  return "barcode";
}

/** Mean absolute variation inside each mosaic block of an RGBA buffer; 0 means no detail survived. */
export function mosaicResidual(data: Uint8ClampedArray, width: number, height: number, block: number, ignoreBottom = 0): number {
  if (width <= 0 || height <= 0 || block <= 0) return Number.POSITIVE_INFINITY;
  let total = 0, count = 0;
  const limitY = Math.max(0, height - ignoreBottom);
  for (let by = 0; by < limitY; by += block) {
    for (let bx = 0; bx < width; bx += block) {
      const base = (by * width + bx) * 4;
      const r = data[base] ?? 0, g = data[base + 1] ?? 0, b = data[base + 2] ?? 0;
      for (const [dx, dy] of [[block - 1, 0], [0, block - 1], [block >> 1, block >> 1], [block - 1, block - 1]] as const) {
        const x = Math.min(width - 1, bx + dx), y = Math.min(limitY - 1, by + dy);
        const i = (y * width + x) * 4;
        total += (Math.abs((data[i] ?? 0) - r) + Math.abs((data[i + 1] ?? 0) - g) + Math.abs((data[i + 2] ?? 0) - b)) / 3;
        count++;
      }
    }
  }
  return count ? total / count : Number.POSITIVE_INFINITY;
}

/** Quality/framing and the required live decoder are checked again before anything is stored. */
export function captureProblem(input: Pick<SmartScanInput, "code" | "captureMode" | "quality" | "redaction">): string | null {
  const q = input.quality;
  if (!clearEnough(q)) return "The photo is not clear enough. Improve the light and hold steady with the shipping label in view.";
  if (input.redaction.regions.some(r => r.x + r.width > 1.001 || r.y + r.height > 1.001)) return "The privacy redaction is outside the photo. Nothing was saved.";
  if (!(input.redaction.residualDetail <= MAX_REDACTION_RESIDUAL)) return "The buyer copy still shows detail that could be private. Nothing was saved.";
  if (input.captureMode === "tracked") {
    if (!input.code || normalizeBarcode(input.code).length < 6) return "A shipping barcode must be detected in the live camera image.";
    if (q.decoder === "photo_only") return "Manual tracking entry or a photo alone cannot verify a tracked package.";
  } else if (input.code || q.decoder !== "photo_only") return "This untracked envelope uses the live photo-only workflow; do not invent a barcode.";
  return null;
}

/** A decoded barcode already proves focus, so these limits only refuse frames that are black, blown out or flat. */
export function clearEnough(q: Pick<CaptureQuality, "clear" | "brightness" | "contrast" | "sharpness">): boolean {
  return q.clear && q.brightness >= 20 && q.brightness <= 250 && q.contrast >= 12 && q.sharpness >= 6;
}

/** Fast luminance/contrast/sharpness measurements from a downscaled live-camera frame. */
export function measureFrame(data: Uint8ClampedArray): Pick<CaptureQuality, "brightness" | "contrast" | "sharpness"> {
  const gray: number[] = [];
  for (let i = 0; i + 3 < data.length; i += 4) gray.push(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!);
  if (!gray.length) return { brightness: 0, contrast: 0, sharpness: 0 };
  const brightness = gray.reduce((a, b) => a + b, 0) / gray.length;
  const contrast = Math.sqrt(gray.reduce((a, b) => a + (b - brightness) ** 2, 0) / gray.length);
  const laplacian = gray.slice(1).reduce((a, v, i) => a + Math.abs(v - gray[i]!), 0) / Math.max(1, gray.length - 1);
  return { brightness, contrast, sharpness: laplacian };
}

export type ShippingStage = "awaiting" | "pack" | "dropoff" | "transit" | "delivered" | "attention";
export function shippingStage(o: { prep_status?: string | null; shipping_status?: string | null; first_scan_at?: string | null; carrier_delivered_at?: string | null; is_late_shipment?: boolean | null; shipping_due_at?: string | null }, now = Date.now()): ShippingStage {
  if (o.carrier_delivered_at || o.prep_status === "delivered" || o.shipping_status === "delivered") return "delivered";
  if (o.is_late_shipment || (o.shipping_due_at && Date.parse(o.shipping_due_at) < now && !o.first_scan_at)) return "attention";
  if (o.first_scan_at || o.prep_status === "shipped" || ["shipped", "in_transit"].includes(o.shipping_status ?? "")) return "transit";
  if (o.prep_status === "ready_for_dropoff") return "dropoff";
  if (["label_created", "prepared", "packed"].includes(o.prep_status ?? "")) return "pack";
  return "awaiting";
}

/** Where the carrier says the parcel is. Separate from Smart Scan, which only proves the seller prepared it. */
export type CarrierStep = "prepared" | "accepted" | "in_transit" | "out_for_delivery" | "delivered" | "delivered_unconfirmed" | "exception";
export const CARRIER_STEP_LABEL: Record<CarrierStep, string> = {
  prepared: "Waiting for the carrier's first scan",
  accepted: "Accepted by the carrier",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivered_unconfirmed: "Marked delivered (not confirmed by the carrier)",
  exception: "Delivery problem reported by the carrier",
};
const CARRIER_PROBLEMS = ["delivery_attempted", "address_issue", "package_held", "package_damaged", "package_lost", "return_to_sender", "package_undeliverable", "package_disposed"];
export function carrierStep(
  o: { shipping_status?: string | null; first_scan_at?: string | null; carrier_delivered_at?: string | null },
  latest?: { tracking_status?: string | null; substatus?: string | null } | null,
): CarrierStep {
  if (o.carrier_delivered_at) return "delivered";
  if (["delivery_failed", "returned", "lost_package"].includes(o.shipping_status ?? "")) return "exception";
  if (latest && (latest.tracking_status === "FAILURE" || latest.tracking_status === "RETURNED" || CARRIER_PROBLEMS.includes(latest.substatus ?? ""))) return "exception";
  if (o.shipping_status === "delivered") return "delivered_unconfirmed";
  if (latest?.tracking_status === "TRANSIT" && latest.substatus === "out_for_delivery") return "out_for_delivery";
  if (o.shipping_status === "in_transit") return "in_transit";
  if (o.first_scan_at || o.shipping_status === "shipped") return "accepted";
  return "prepared";
}

export function shippingDeadlineLabel(due: string | null | undefined, now = Date.now()): string | null {
  if (!due || !Number.isFinite(Date.parse(due))) return null;
  const ms = Date.parse(due) - now;
  const abs = Math.abs(ms), hours = Math.floor(abs / 3_600_000), days = Math.floor(hours / 24);
  const span = days >= 1 ? `${days}d ${hours % 24}h` : `${hours}h ${Math.floor((abs % 3_600_000) / 60_000)}m`;
  return ms < 0 ? `Overdue by ${span}` : `Ship within ${span}`;
}

export function scopedOwnerCanScan(userId: string, orderId: string): boolean {
  // The Team Testing exception for one named account on one named order is not carried here: only the seller scans.
  void userId; void orderId;
  return false;
}

export function smartScanError(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason ?? "");
  if (/wrong_or_unauthorized|unauthorized_shipment|unmatched/i.test(text)) return "This barcode does not match an authorized shipment. No evidence or order status was saved.";
  if (/voided|closed/i.test(text)) return "This label is voided or the order is closed. Use the current replacement label; history is retained.";
  if (/ambiguous/i.test(text)) return "This barcode matches more than one shipment. Nothing was saved; scan from the order's own Scan button instead.";
  if (/already_in_carrier_custody|already_verified/i.test(text)) return "This shipment was already verified or entered carrier custody. Do not capture duplicate evidence.";
  if (/not_eligible_untracked|untracked_must_be_individual/i.test(text)) return "Only an eligible individual trading-card envelope can use photo-only preparation.";
  if (/tracking_mode_mismatch/i.test(text)) return "Choose the workflow that matches this order's tracking.";
  if (/redaction/i.test(text)) return "The privacy-protected buyer copy could not be verified. Nothing was saved.";
  if (/quality/i.test(text)) return "The label photo did not pass the clarity check. Hold steady in brighter light and scan again.";
  return "PB Smart Scan could not verify this package. No preparation status was changed; please retry in the same camera session.";
}

/** A loaded private photo is visible only while the same authenticated viewer is still active. */
export function smartScanPhotoForViewer(viewerId: string | null | undefined, loadedFor: string | null): boolean {
  return !!viewerId && viewerId === loadedFor;
}
