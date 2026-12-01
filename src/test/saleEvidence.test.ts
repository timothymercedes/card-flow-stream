import { describe, expect, it } from "vitest";
import { deliveryConfirmedAt, isTypingTarget, looksBlank, looksFrozen, recorded, sniffEvidenceFile, validateCapturePhrase, videoRemovalDate } from "@/lib/saleEvidence";

const box = (type: string, payload: number) => { const b = new Uint8Array(8 + payload); new DataView(b.buffer).setUint32(0, 8 + payload); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); return b; };
const join = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const jpeg = () => { const b = new Uint8Array(200).fill(7); b.set([0xff, 0xd8, 0xff, 0xe0]); b.set([0xff, 0xd9], 198); return b; };
const webm = () => { const b = new Uint8Array(300).fill(1); b.set([0x1a, 0x45, 0xdf, 0xa3]); b.set([0x77, 0x65, 0x62, 0x6d], 24); b.set([0x18, 0x53, 0x80, 0x67], 70); b.set([0x1f, 0x43, 0xb6, 0x75], 120); return b; };

describe("F8 photo key", () => {
  it("does nothing while the seller types in chat, search, price or any text box", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "input"]) expect(isTypingTarget({ tagName })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", getAttribute: () => "textbox" })).toBe(true);
    expect(isTypingTarget({ tagName: "SPAN", closest: () => ({}) })).toBe(true);
  });
  it("works everywhere else on the page", () => {
    expect(isTypingTarget({ tagName: "BODY" })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON", getAttribute: () => null, closest: () => null })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("seller's voice capture phrase", () => {
  it("accepts a custom phrase and tidies it", () => expect(validateCapturePhrase("  Snap  the Card! ")).toEqual({ ok: true, phrase: "snap the card" }));
  it("refuses phrases that are too short or too long", () => {
    expect(validateCapturePhrase("go").ok).toBe(false);
    expect(validateCapturePhrase("one two three four five six").ok).toBe(false);
  });
  it("refuses words that already run the auction, including the seller's own triggers", () => {
    expect(validateCapturePhrase("sold").ok).toBe(false);
    expect(validateCapturePhrase("photo next round").ok).toBe(false);
    expect(validateCapturePhrase("charizard", ["Charizard"]).ok).toBe(false);
  });
});

describe("file checks before evidence is accepted", () => {
  it("accepts a complete camera JPEG and refuses a cut-off one", () => {
    expect(sniffEvidenceFile(jpeg())?.kind).toBe("photo");
    expect(sniffEvidenceFile(jpeg().subarray(0, 150))).toBeNull();
  });
  it("accepts an MP4 whose parts add up, and refuses a cut-off or header-less one", () => {
    const mp4 = join(box("ftyp", 16), box("moov", 40), box("moof", 16), box("mdat", 64));
    expect(sniffEvidenceFile(mp4)).toEqual({ kind: "video", contentType: "video/mp4", ext: "mp4" });
    expect(sniffEvidenceFile(mp4.subarray(0, mp4.length - 10))).toBeNull();
    expect(sniffEvidenceFile(join(box("ftyp", 16), box("mdat", 64)))).toBeNull();
    expect(sniffEvidenceFile(join(box("ftyp", 16), box("moov", 60)))).toBeNull();
  });
  it("accepts a WebM with header, segment and media, and refuses one without media", () => {
    expect(sniffEvidenceFile(webm())?.contentType).toBe("video/webm");
    const noCluster = webm(); noCluster.set([1, 1, 1, 1], 120);
    expect(sniffEvidenceFile(noCluster)).toBeNull();
  });
  it("refuses anything that is not a photo or video, whatever it claims to be", () => {
    expect(sniffEvidenceFile(new TextEncoder().encode("<html>".padEnd(100, "x")))).toBeNull();
    expect(sniffEvidenceFile(new Uint8Array(10))).toBeNull();
  });
});

describe("blank and frozen footage", () => {
  it("flags a covered or black camera", () => { expect(looksBlank(Array(256).fill(0))).toBe(true); expect(looksBlank(Array(256).fill(128))).toBe(true); });
  it("accepts a normal picture", () => expect(looksBlank(Array.from({ length: 256 }, (_, i) => (i * 37) % 255))).toBe(false));
  it("flags identical frames as frozen and moving frames as fine", () => {
    const a = Array.from({ length: 64 }, (_, i) => i * 3);
    expect(looksFrozen(a, [...a])).toBe(true);
    expect(looksFrozen(a, a.map((v) => v + 9))).toBe(false);
  });
});

describe("five-day video retention start", () => {
  it("does not start from shipping, drop-off or a plain delivered mark", () => {
    const o = { shipped_at: "2026-11-01T00:00:00Z", dropoff_scanned_at: "2026-11-01T00:00:00Z", delivered_at: "2026-11-03T00:00:00Z", carrier_delivered_at: null, buyer_received_at: null };
    expect(deliveryConfirmedAt(o)).toBeNull();
    expect(videoRemovalDate(o)).toBeNull();
  });
  it("starts at carrier-confirmed delivery or the buyer's confirmed receipt, five days later", () => {
    expect(videoRemovalDate({ carrier_delivered_at: "2026-12-01T10:00:00Z" })?.toISOString()).toBe("2026-12-06T10:00:00.000Z");
    expect(videoRemovalDate({ buyer_received_at: "2026-12-02T10:00:00Z" })?.toISOString()).toBe("2026-12-07T10:00:00.000Z");
  });
});

describe("financial values on receipts", () => {
  it("shows stored values untouched and says so when nothing was stored", () => {
    expect(recorded(123, "cents")).toBe("$1.23");
    expect(recorded(25.8, "dollars")).toBe("$25.80");
    expect(recorded(null, "cents")).toBe("Not recorded");
    expect(recorded(undefined, "dollars")).toBe("Not recorded");
    expect(recorded(0, "cents")).toBe("$0.00");
  });
});
