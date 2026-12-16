import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from "@zxing/library";
import { applyZxingCode128Fix } from "./zxingCode128Fix";
import { halve, localThreshold, rotate90, sharpenRows, toGray } from "./barcodePrep";

/**
 * PB Smart Scan's cross-browser shipping-barcode decoder (iPhone Safari and any browser without a device decoder).
 * Carrier tracking barcodes are 1D (Code 128 / GS1-128, Code 39), so 2D readers are not run: they cost most of the
 * time per frame and never carry the tracking number on their own. Each frame is tried in several preparations:
 * raw, sharpened (slight defocus/shake), local contrast (grey parcel beside a white label) and turned 90°.
 */
export type DecodeMode = "raw" | "sharp2" | "sharp4" | "soft" | "strict" | "sharpSoft" | "rotRaw" | "rotSharp";
export const ROTATING_MODES: DecodeMode[] = ["sharp2", "soft", "sharp4", "strict", "rotRaw", "sharpSoft", "rotSharp"];
export const ALL_MODES: DecodeMode[] = ["raw", ...ROTATING_MODES];
export type DecodeHit = { text: string; format: string; mode: DecodeMode; box: { x: number; y: number; width: number; height: number } | null };
export type DecodeOutcome = { hit: DecodeHit | null; tried: number; ms: number; error: string | null };

let reader: MultiFormatReader | null = null;
function getReader() {
  if (reader) return reader;
  applyZxingCode128Fix();
  reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.CODE_39]],
    [DecodeHintType.TRY_HARDER, true],
    [DecodeHintType.ASSUME_GS1, true],
  ]));
  return reader;
}

function prepare(mode: DecodeMode, gray: Uint8ClampedArray, w: number, h: number): { data: Uint8ClampedArray; w: number; h: number; rotated: boolean } {
  switch (mode) {
    case "raw": return { data: gray, w, h, rotated: false };
    case "sharp2": return { data: sharpenRows(gray, w, h, 2, 1.5), w, h, rotated: false };
    case "sharp4": return { data: sharpenRows(gray, w, h, 4, 3), w, h, rotated: false };
    case "soft": return { data: localThreshold(gray, w, h, "soft"), w, h, rotated: false };
    case "strict": return { data: localThreshold(gray, w, h, "strict"), w, h, rotated: false };
    case "sharpSoft": return { data: localThreshold(sharpenRows(gray, w, h, 3, 2.5), w, h, "soft"), w, h, rotated: false };
    case "rotRaw": return { data: rotate90(gray, w, h), w: h, h: w, rotated: true };
    case "rotSharp": return { data: sharpenRows(rotate90(gray, w, h), h, w, 3, 2), w: h, h: w, rotated: true };
  }
}

/** Try the given preparations on one grey frame, stopping at the first read. */
export function decodeGray(gray: Uint8ClampedArray, width: number, height: number, modes: DecodeMode[]): DecodeOutcome {
  const t0 = Date.now();
  const r = getReader();
  let tried = 0, error: string | null = null;
  for (const mode of modes) {
    tried++;
    try {
      const p = prepare(mode, gray, width, height);
      const result = r.decodeWithState(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(p.data, p.w, p.h))));
      const pts = (result.getResultPoints() ?? []).map(pt => p.rotated ? { x: pt.getY(), y: height - 1 - pt.getX() } : { x: pt.getX(), y: pt.getY() });
      let box: DecodeHit["box"] = null;
      if (pts.length >= 2) {
        const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const span = Math.max(maxX - minX, maxY - minY);
        const bw = Math.max(maxX - minX, span * 0.3), bh = Math.max(maxY - minY, span * 0.3);
        box = { x: Math.max(0, (minX + maxX - bw) / 2 / width), y: Math.max(0, (minY + maxY - bh) / 2 / height), width: Math.min(1, bw / width), height: Math.min(1, bh / height) };
      }
      return { hit: { text: result.getText(), format: BarcodeFormat[result.getBarcodeFormat()] ?? "UNKNOWN", mode, box }, tried, ms: Date.now() - t0, error: null };
    } catch (e) {
      const name = e instanceof Error ? e.name || e.constructor.name : "";
      if (!/NotFound|Checksum|Format/.test(name)) error = name || "decoder error";
    }
  }
  return { hit: null, tried, ms: Date.now() - t0, error };
}

/** A one-tap still: every preparation at full size, then at half size (large stills carry more sensor noise). */
export function decodeStill(gray: Uint8ClampedArray, width: number, height: number): DecodeOutcome {
  const full = decodeGray(gray, width, height, ALL_MODES);
  if (full.hit || Math.max(width, height) < 1600) return full;
  const small = halve(gray, width, height);
  const half = decodeGray(small.data, small.width, small.height, ALL_MODES);
  return { ...half, tried: full.tried + half.tried, ms: full.ms + half.ms };
}

/** RGBA camera pixels → decode. Used by the worker and by the main-thread fallback alike. */
export function decodeRgba(rgba: Uint8ClampedArray, width: number, height: number, modes: DecodeMode[] | "still"): DecodeOutcome {
  const gray = toGray(rgba, width, height);
  return modes === "still" ? decodeStill(gray, width, height) : decodeGray(gray, width, height, modes);
}
