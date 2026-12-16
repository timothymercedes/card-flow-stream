import { describe, expect, it } from "vitest";
import { Code128Reader } from "@zxing/library";
import { ALL_MODES, decodeGray, decodeStill } from "@/lib/barcodeDecode";
import { barcodeKind, matchTracking, pickShipment, trackingCandidates } from "@/lib/smartScan";

// Realistic USPS IMpb GS1-128 symbol (FNC1 + 420 + ZIP+4, FNC1, 22-digit tracking), built from the library's own pattern table.
const patterns = (Code128Reader as unknown as { CODE_PATTERNS: ArrayLike<number>[] }).CODE_PATTERNS;
function modules(zip: string, tracking: string): number[] {
  const digits = (s: string) => s.match(/../g)!.map(Number);
  const values = [105, 102, ...digits(`420${zip}`), 102, ...digits(tracking)];
  const check = values.reduce((sum, v, i) => sum + v * (i === 0 ? 1 : i), 0) % 103;
  const bits: number[] = [];
  [...values, check, 106].flatMap(v => Array.from(patterns[v]!)).forEach((w, i) => { for (let k = 0; k < w; k++) bits.push(i % 2 === 0 ? 1 : 0); });
  return bits;
}

/** A portrait phone frame (width x 360 rows) with the barcode at `px` pixels per module, defocus blur, noise and a grey parcel around the label. */
function phoneFrame(bits: number[], px: number, blur: number, noise: number, width = 1080, offset = 0) {
  const height = 360, row = new Float32Array(width).fill(140);
  const start = Math.round((width - bits.length * px) / 2) + offset;
  for (let x = Math.max(0, start - 60); x < Math.min(width, start + bits.length * px + 60); x++) row[x] = 228;
  bits.forEach((b, i) => { if (b) for (let k = 0; k < px; k++) { const x = start + i * px + k; if (x >= 0 && x < width) row[x] = 32; } });
  let cur = row;
  for (let p = 0; p < blur; p++) { const n = new Float32Array(width); for (let x = 0; x < width; x++) n[x] = ((cur[x - 1] ?? cur[x]!) + cur[x]! + (cur[x + 1] ?? cur[x]!)) / 3; cur = n; }
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = cur[x]! * (1 - 0.15 * x / width) + rand() * noise;
  return { gray: out, width, height };
}

const tracking = "9300120845500133283573", zip = "142151711";
const bits = modules(zip, tracking);

describe("PB Smart Scan live decoder (the code the phone runs)", () => {
  it("reads a well-framed label on the first, fastest preparation", () => {
    const f = phoneFrame(bits, 3, 1, 5);
    const out = decodeGray(f.gray, f.width, f.height, ["raw"]);
    expect(out.hit && matchTracking(out.hit.text, tracking)).toBe(tracking);
  });
  it("recovers a slightly out-of-focus label that the raw frame cannot read", () => {
    const f = phoneFrame(bits, 4, 8, 4);
    expect(decodeGray(f.gray, f.width, f.height, ["raw"]).hit).toBeNull();
    const out = decodeGray(f.gray, f.width, f.height, ALL_MODES);
    expect(out.hit && matchTracking(out.hit.text, tracking)).toBe(tracking);
    expect(out.hit?.mode).not.toBe("raw");
  });
  it("cannot read a barcode whose end is outside the frame (why the whole barcode must fit in the box)", () => {
    const f = phoneFrame(bits, 5, 1, 4, 1080, 260);
    expect(decodeStill(f.gray, f.width, f.height).hit).toBeNull();
  });
  it("one-tap still decodes the same label from a large camera photo", () => {
    const f = phoneFrame(bits, 6, 3, 6, 2400);
    const out = decodeStill(f.gray, f.width, f.height);
    expect(out.hit && matchTracking(out.hit.text, tracking)).toBe(tracking);
  });
});

describe("PB Smart Scan matches carrier barcodes to stored shipments exactly", () => {
  const row = (id: string, t: string | null, group: string | null = null, buyer = "b1") => ({ id, tracking_number: t, seller_id: "s1", buyer_id: buyer, order_group_id: group });
  it("USPS IMpb with routing ZIP matches its saved tracking", () => {
    const picked = pickShipment([row("o1", tracking), row("o2", "9400111899223197428490")], `]C1420${zip}\u001d${tracking}`);
    expect(picked).toEqual({ order: row("o1", tracking), tracking });
  });
  it("UPS 1Z barcode matches", () => {
    expect(pickShipment([row("o1", "1Z999AA10123456784")], "1Z999AA10123456784")).toMatchObject({ tracking: "1Z999AA10123456784" });
    expect(barcodeKind("1Z999AA10123456784")).toBe("UPS");
  });
  it("FedEx 34-digit label barcode matches the 12-digit tracking it ends with", () => {
    const raw = "1001901781800030800000449012345678";
    expect(trackingCandidates(raw)).toContain("449012345678".slice(-12));
    expect(pickShipment([row("o1", raw.slice(-12))], raw)).toMatchObject({ tracking: raw.slice(-12) });
  });
  it("refuses a decode that matches two different stored tracking numbers", () => {
    const raw = "1001901781800030800000449012345678";
    expect(pickShipment([row("o1", raw.slice(-12)), row("o2", raw.slice(-15))], raw)).toEqual({ error: "ambiguous" });
  });
  it("allows one tracking number shared by a combined shipment, refuses it across unrelated orders", () => {
    expect(pickShipment([row("o1", tracking, "g1"), row("o2", tracking, "g1")], tracking)).toMatchObject({ tracking });
    expect(pickShipment([row("o1", tracking, "g1"), row("o2", tracking, "g2")], tracking)).toEqual({ error: "ambiguous" });
    expect(pickShipment([row("o1", tracking, "g1"), row("o2", tracking, "g1", "other-buyer")], tracking)).toEqual({ error: "ambiguous" });
  });
  it("never matches a partial or different number", () => {
    expect(pickShipment([row("o1", tracking)], tracking.slice(0, 20))).toEqual({ error: "unmatched" });
    expect(pickShipment([row("o1", null)], tracking)).toEqual({ error: "unmatched" });
  });
});
