import { describe, expect, it } from "vitest";
import { BarcodeFormat, BinaryBitmap, BitArray, Code128Reader, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from "@zxing/library";
import { matchTracking, normalizeBarcode } from "@/lib/smartScan";
import { localThreshold, rotate90 } from "@/lib/barcodePrep";
import { applyZxingCode128Fix } from "@/lib/zxingCode128Fix";

const originalFindStart = (Code128Reader as unknown as { findStartPattern: (row: unknown) => Int32Array }).findStartPattern;
applyZxingCode128Fix();

// A realistic USPS IMpb label barcode: GS1-128, Code Set C, FNC1 + "420" + ZIP+4, FNC1, then the 22-digit tracking number.
const patterns = (Code128Reader as unknown as { CODE_PATTERNS: ArrayLike<number>[] }).CODE_PATTERNS;
function gs1Modules(zip: string, tracking: string): number[] {
  const digits = (s: string) => s.match(/../g)!.map(Number);
  const values = [105, 102, ...digits(`420${zip}`), 102, ...digits(tracking)];
  const check = values.reduce((sum, v, i) => sum + v * (i === 0 ? 1 : i), 0) % 103;
  const widths = [...values, check, 106].flatMap((v) => Array.from(patterns[v]!));
  const bits: number[] = [];
  widths.forEach((w, i) => { for (let k = 0; k < w; k++) bits.push(i % 2 === 0 ? 1 : 0); });
  return bits;
}

/** Render like a phone frame: px per module, blur, sensor noise and dim, uneven light. */
function frame(bits: number[], px: number, opts: { blur: number; noise: number; low: number; high: number; surround?: boolean }) {
  // surround: grey parcel either side of the white label and the label's black border line before the barcode
  const pad = opts.surround ? 300 : 0;
  const quiet = 12 * px, width = bits.length * px + 2 * quiet + 40 + 2 * pad, height = 140;
  const row = new Float32Array(width).fill(opts.high);
  if (opts.surround) {
    for (let x = 0; x < pad - 40; x++) { row[x] = 140; row[width - 1 - x] = 140; }
    for (let x = pad - 40; x < pad - 34; x++) row[x] = opts.low;
  }
  bits.forEach((b, i) => { if (b) for (let k = 0; k < px; k++) row[pad + quiet + 20 + i * px + k] = opts.low; });
  let blurred = row;
  for (let pass = 0; pass < opts.blur; pass++) {
    const next = new Float32Array(width);
    for (let x = 0; x < width; x++) next[x] = ((blurred[x - 1] ?? opts.high) + blurred[x]! + (blurred[x + 1] ?? opts.high)) / 3;
    blurred = next;
  }
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const lum = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const shade = 1 - 0.18 * (x / width);
    lum[y * width + x] = Math.max(0, Math.min(255, blurred[x]! * shade + rand() * opts.noise));
  }
  return { lum, width, height };
}

function decode(raw: Uint8ClampedArray, width: number, height: number, sideways = false) {
  // The same attempts PB Smart Scan's cross-browser decoder cycles through: soft and strict local contrast, then raw.
  const turned = sideways ? rotate90(raw, width, height) : raw;
  const [w, h] = sideways ? [height, width] : [width, height];
  const reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]], [DecodeHintType.TRY_HARDER, true], [DecodeHintType.ASSUME_GS1, true]]));
  let last: unknown = null;
  for (const lum of [localThreshold(turned, w, h, "soft"), localThreshold(turned, w, h, "strict"), turned]) {
    try { return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, w, h)))).getText(); } catch (e) { last = e; }
  }
  throw last;
}

describe("PB Smart Scan reads realistic USPS Ground Advantage barcodes", () => {
  const tracking = "9300120845500133283573", zip = "142151711";
  const bits = gs1Modules(zip, tracking);
  const cases = [
    { name: "sharp close-up", px: 4, blur: 0, noise: 4, low: 20, high: 235 },
    { name: "soft focus", px: 3, blur: 2, noise: 10, low: 45, high: 210 },
    { name: "dim, low contrast", px: 3, blur: 1, noise: 8, low: 60, high: 170 },
    { name: "farther away", px: 2, blur: 1, noise: 8, low: 30, high: 220 },
    { name: "label border and parcel beside it", px: 3, blur: 1, noise: 6, low: 30, high: 225, surround: true },
    { name: "close-up on a parcel, soft focus", px: 4, blur: 3, noise: 6, low: 40, high: 215, surround: true },
  ];
  it("finds the GS1-128 start code even after a label border (upstream reader defect)", () => {
    const { lum, width } = frame(bits, 3, { blur: 0, noise: 0, low: 20, high: 235, surround: true });
    const row = new BitArray(width);
    for (let x = 0; x < width; x++) if (lum[70 * width + x]! < 128) row.set(x);
    let before: number | null = null;
    try { before = originalFindStart.call(Code128Reader, row)[2] ?? null; } catch { before = null; }
    const after = (Code128Reader as unknown as { findStartPattern: (r: unknown) => Int32Array }).findStartPattern(row)[2];
    expect(before).not.toBe(105);
    expect(after).toBe(105);
  });
  it("reads a label held sideways", () => {
    const { lum, width, height } = frame(bits, 3, { blur: 1, noise: 6, low: 30, high: 225, surround: true });
    const rot = rotate90(lum, width, height); // the camera sees the bars horizontally
    expect(matchTracking(decode(rot, height, width, true), tracking)).toBe(tracking);
  });
  for (const c of cases) {
    it(`decodes and matches the saved tracking (${c.name})`, () => {
      const { lum, width, height } = frame(bits, c.px, c);
      const text = decode(lum, width, height);
      expect(text.replace(/^\]C1/, "").replace(/\u001d/g, "")).toBe(`420${zip}${tracking}`);
      expect(matchTracking(text, tracking)).toBe(tracking);
      // The earlier exact comparison is why the physical USPS label never matched.
      expect(normalizeBarcode(text)).not.toBe(tracking);
    });
  }
});
