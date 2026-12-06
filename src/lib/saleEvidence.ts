/**
 * Live Sale evidence: rules shared by the browser and the server. Pure, no I/O.
 * Fees, tax, shipping, commission and payouts are never computed here — screens only show stored order values.
 */
export const CAPTURE_SOURCES = ["manual_f8", "manual_voice", "manual_touch", "auto_backup", "auto_clip"] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];
export type PhotoSource = Exclude<CaptureSource, "auto_clip">;
export type EvidenceKind = "photo" | "video";

export const SOURCE_LABEL: Record<CaptureSource, string> = {
  manual_f8: "Seller photo (F8 key)",
  manual_voice: "Seller photo (voice)",
  manual_touch: "Seller photo (camera button)",
  auto_backup: "Automatic backup photo",
  auto_clip: "Sale clip",
};
/**
 * The automatic backup photo in the last 2 seconds of a round is evidence for a sale,
 * so it is taken only once a bid has been accepted (a bidder and a bid above $0).
 */
export function shouldTakeAutoBackup(i: { remainingMs: number; alreadyTaken: boolean; bidderId: string | null | undefined; currentBid: number | string | null | undefined }): boolean {
  if (i.alreadyTaken) return false;
  if (!(i.remainingMs > 0 && i.remainingMs <= 2000)) return false;
  if (typeof i.bidderId !== "string" || !i.bidderId) return false;
  const bid = Number(i.currentBid ?? 0);
  return Number.isFinite(bid) && bid > 0;
}
export const isManualSource = (s: string): boolean => s === "manual_f8" || s === "manual_voice" || s === "manual_touch";

export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 12 * 1024 * 1024;
export const DEFAULT_CAPTURE_PHRASE = "capture photo";
export const VIDEO_RETENTION_DAYS = 5;

type TargetLike = { tagName?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null; closest?: (s: string) => unknown } | null | undefined;
/** True while the person is typing (chat, search, price, any text box), so F8 must do nothing. */
export function isTypingTarget(t: TargetLike): boolean {
  if (!t) return false;
  const tag = (t.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (t.isContentEditable) return true;
  const role = t.getAttribute?.("role");
  if (role === "textbox" || role === "searchbox" || role === "combobox") return true;
  return !!t.closest?.('[contenteditable=""],[contenteditable="true"],[role="textbox"]');
}

export function normalizeCapturePhrase(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
/** Words that already run the auction; a capture phrase may not contain or equal them. */
export const RESERVED_VOICE_WORDS = ["next", "next round", "go go go", "start auction", "start round", "start now", "sold", "going once going twice", "extend", "add time", "more time", "end live", "stop live", "end stream"];

export function validateCapturePhrase(raw: string, reserved: readonly string[] = []): { ok: true; phrase: string } | { ok: false; error: string } {
  const phrase = normalizeCapturePhrase(raw);
  const words = phrase.split(" ").filter(Boolean);
  if (phrase.length < 4 || phrase.length > 40) return { ok: false, error: "Use 4 to 40 letters or numbers." };
  if (words.length > 5) return { ok: false, error: "Use five words or fewer." };
  if (words.length === 1 && phrase.length < 4) return { ok: false, error: "A single word must have at least 4 letters." };
  const taken = [...RESERVED_VOICE_WORDS, ...reserved].map(normalizeCapturePhrase).filter(Boolean);
  const clash = taken.find((t) => ` ${phrase} `.includes(` ${t} `) || ` ${t} `.includes(` ${phrase} `));
  if (clash) return { ok: false, error: `"${clash}" already controls the auction. Pick a different phrase.` };
  return { ok: true, phrase };
}

export type SniffedFile = { kind: EvidenceKind; contentType: "image/jpeg" | "video/mp4" | "video/webm"; ext: "jpg" | "mp4" | "webm" };

function u32(b: Uint8Array, i: number): number { return ((b[i] ?? 0) * 0x1000000) + (((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)); }
function tag(b: Uint8Array, i: number): string { return String.fromCharCode(b[i] ?? 0, b[i + 1] ?? 0, b[i + 2] ?? 0, b[i + 3] ?? 0); }
function indexOfBytes(b: Uint8Array, pat: readonly number[], from = 0): number {
  outer: for (let i = from; i <= b.length - pat.length; i++) { for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer; return i; }
  return -1;
}

/**
 * Decides what a file really is from its bytes (never from its name or the type the sender claims),
 * and refuses cut-off or malformed files: a JPEG must be complete, an MP4's boxes must add up to the
 * file length and include the movie header and media data, a WebM must have its header, a segment and a cluster.
 */
export function sniffEvidenceFile(b: Uint8Array): SniffedFile | null {
  if (b.length < 64) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let end = b.length - 1; while (end > 2 && b[end] === 0) end--;
    return b[end] === 0xd9 && b[end - 1] === 0xff ? { kind: "photo", contentType: "image/jpeg", ext: "jpg" } : null;
  }
  if (tag(b, 4) === "ftyp") {
    let i = 0; let moov = false; let media = false;
    while (i < b.length) {
      if (i + 8 > b.length) return null;
      let size = u32(b, i); const type = tag(b, i + 4);
      if (size === 1) { if (i + 16 > b.length || u32(b, i + 8) !== 0) return null; size = u32(b, i + 12); }
      else if (size === 0) size = b.length - i;
      if (size < 8 || i + size > b.length) return null;
      if (type === "moov") moov = true;
      if (type === "mdat" && size > 16) media = true;
      i += size;
    }
    return moov && media ? { kind: "video", contentType: "video/mp4", ext: "mp4" } : null;
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    const head = b.subarray(0, 64);
    const webm = indexOfBytes(head, [0x77, 0x65, 0x62, 0x6d]) > 0;
    const segment = indexOfBytes(b, [0x18, 0x53, 0x80, 0x67]);
    const cluster = segment > 0 ? indexOfBytes(b, [0x1f, 0x43, 0xb6, 0x75], segment) : -1;
    return webm && cluster > 0 && b.length - cluster > 32 ? { kind: "video", contentType: "video/webm", ext: "webm" } : null;
  }
  return null;
}

/** Brightness samples (0-255) of a frame: nearly identical values mean a blank or covered camera. */
export function looksBlank(luma: readonly number[]): boolean {
  if (luma.length < 16) return true;
  const mean = luma.reduce((a, v) => a + v, 0) / luma.length;
  const variance = luma.reduce((a, v) => a + (v - mean) ** 2, 0) / luma.length;
  return variance < 12 || mean < 6;
}
/** Two frames taken at different moments of a clip that are pixel-for-pixel the same mean frozen footage. */
export function looksFrozen(a: readonly number[], b: readonly number[]): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return diff / a.length < 0.15;
}

type DeliveryLike = { carrier_delivered_at?: string | null; buyer_received_at?: string | null };
/** Delivery counts only when the carrier confirmed it or the buyer confirmed receipt. Drop-off, labels and shipping never count. */
export function deliveryConfirmedAt(o: DeliveryLike): Date | null {
  const times = [o.carrier_delivered_at, o.buyer_received_at].filter((v): v is string => !!v).map((v) => new Date(v).getTime()).filter((n) => Number.isFinite(n));
  return times.length ? new Date(Math.min(...times)) : null;
}
/** When a video with no case history becomes eligible for removal; null until delivery is confirmed. */
export function videoRemovalDate(o: DeliveryLike): Date | null {
  const d = deliveryConfirmedAt(o);
  return d ? new Date(d.getTime() + VIDEO_RETENTION_DAYS * 86_400_000) : null;
}

/** Shows a stored money value exactly as recorded; nothing is recalculated. */
export function recorded(value: number | null | undefined, unit: "cents" | "dollars"): string {
  if (value == null || !Number.isFinite(Number(value))) return "Not recorded";
  const n = unit === "cents" ? Number(value) / 100 : Number(value);
  return `$${n.toFixed(2)}`;
}

export const FAILURE_TEXT: Record<string, string> = {
  order_not_found: "That sale could not be found.", not_order_seller: "This sale belongs to another seller.", not_live_sale: "Only live sales take live evidence.",
  path_mismatch: "The file did not match the sale.", unverified_bytes: "The file could not be verified.", capture_window_closed: "Too much time passed since the sale.",
  captured_outside_sale: "The capture was not taken during this sale.", evidence_reused: "This picture was already used for another sale.", limit_reached: "This sale already has its evidence.",
  bad_file: "The file was damaged or not a camera capture.", too_large: "The file was too large.", storage_failed: "The file could not be saved.", readback_failed: "The saved file could not be read back.",
};
