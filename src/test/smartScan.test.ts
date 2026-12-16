import { describe, expect, it } from "vitest";
import { smartScanPhotoForViewer, captureProblem, matchTracking, measureFrame, mosaicResidual, normalizeBarcode, scopedOwnerCanScan, shippingDeadlineLabel, shippingStage, trackingCandidates, SMART_SCAN_TEST_ORDER, SMART_SCAN_TEST_OWNER, type SmartScanInput } from "@/lib/smartScan";

const quality = { width: 1280, height: 720, brightness: 110, contrast: 40, sharpness: 20, clear: true, labelInFrame: true as const, decoder: "native" as const };
const redaction = { complete: true as const, stamped: true as const, locationMetadataStripped: true as const, method: "full_frame_mosaic" as const, residualDetail: 0, regions: [{ x: 0, y: 0, width: 1, height: 1 }] };
const base = { code: "9300120845500133283573", captureMode: "tracked" as const, quality, redaction };

describe("PB Smart Scan capture rules", () => {
  it("requires an actual decoded shipping barcode for tracked packages", () => {
    expect(captureProblem(base)).toBeNull();
    expect(captureProblem({ ...base, code: null })).toContain("barcode");
    expect(captureProblem({ ...base, quality: { ...quality, decoder: "photo_only" } })).toContain("Manual tracking");
    expect(normalizeBarcode(" 9300 1208 ")).toBe("93001208");
  });
  it("allows only live photo-only capture for the untracked exception", () => {
    const photo = { ...base, code: null, captureMode: "untracked" as const, quality: { ...quality, decoder: "photo_only" as const } };
    expect(captureProblem(photo)).toBeNull();
    expect(captureProblem({ ...photo, code: "invented" })).toContain("do not invent");
    expect(captureProblem({ ...photo, quality: { ...quality, decoder: "native" } })).toContain("photo-only");
  });
  it("fails closed for black or washed-out frames and for buyer copies that keep detail", () => {
    expect(captureProblem({ ...base, quality: { ...quality, clear: false } })).toContain("not clear");
    expect(captureProblem({ ...base, quality: { ...quality, brightness: 5 } })).toContain("not clear");
    expect(captureProblem({ ...base, redaction: { ...redaction, regions: [{ x: 0.8, y: 0.2, width: 0.4, height: 0.6 }] } })).toContain("outside");
    expect(captureProblem({ ...base, redaction: { ...redaction, residualDetail: 9 } })).toContain("private");
  });
  it("does not require the whole package: a bright close-up of a white label passes", () => {
    expect(captureProblem({ ...base, quality: { ...quality, brightness: 238, contrast: 30, sharpness: 8 } })).toBeNull();
  });
  it("measures zero residual only when every mosaic block is uniform", () => {
    const w = 8, h = 8, flat = new Uint8ClampedArray(w * h * 4).fill(120);
    expect(mosaicResidual(flat, w, h, 4)).toBe(0);
    const detailed = flat.slice(); detailed[(1 * w + 1) * 4] = 0; detailed[(3 * w + 3) * 4] = 255;
    expect(mosaicResidual(detailed, w, h, 4)).toBeGreaterThan(0);
  });
  it("measures real pixel luminance and variation rather than trusting a filename", () => {
    const dark = new Uint8ClampedArray(4 * 100).fill(0);
    const bright = new Uint8ClampedArray(4 * 100).fill(255);
    const mixed = new Uint8ClampedArray(4 * 100).fill(0);
    for (let i = 0; i < mixed.length; i += 8) { mixed[i] = 255; mixed[i + 1] = 255; mixed[i + 2] = 255; mixed[i + 3] = 255; }
    expect(measureFrame(dark).brightness).toBe(0);
    expect(measureFrame(bright).brightness).toBeCloseTo(255, 10);
    expect(measureFrame(mixed).contrast).toBeGreaterThan(100);
    expect(measureFrame(mixed).sharpness).toBeGreaterThan(0);
  });
});

describe("USPS IMpb (GS1-128) barcode matching", () => {
  const tracking = "9300120845500133283573";
  it("matches the label barcode however the decoder reports the 420 + ZIP routing prefix", () => {
    const gs = String.fromCharCode(29);
    expect(matchTracking(`]C1420142151711${gs}${tracking}`, tracking)).toBe(tracking);
    expect(matchTracking(`420142151711${tracking}`, tracking)).toBe(tracking);
    expect(matchTracking(`42014215${tracking}`, tracking)).toBe(tracking);
    expect(matchTracking(`42014215${gs}${tracking}`, tracking)).toBe(tracking);
    expect(matchTracking(tracking, tracking)).toBe(tracking);
    expect(matchTracking("9300 1208 4550 0133 2835 73", tracking)).toBe(tracking);
  });
  it("never matches a different label, a partial number or a missing saved tracking", () => {
    expect(matchTracking("4201421517119300120845500133283574", tracking)).toBeNull();
    expect(matchTracking("93001208455001332835", tracking)).toBeNull();
    expect(matchTracking(`420142151711${tracking}`, null)).toBeNull();
    expect(matchTracking("1Z999AA10123456784", tracking)).toBeNull();
    expect(trackingCandidates(`420142151711${tracking}`)).not.toContain("1711" + tracking);
  });
});

describe("Shipping Center stages and Owner scope", () => {
  it("keeps preparation, carrier acceptance and delivered stages distinct", () => {
    expect(shippingStage({ prep_status: "ready_for_dropoff", shipping_status: "label_created" })).toBe("dropoff");
    expect(shippingStage({ prep_status: "ready_for_dropoff", first_scan_at: "2026-12-14T00:00:00Z" })).toBe("transit");
    expect(shippingStage({ prep_status: "ready_for_dropoff", carrier_delivered_at: "2026-12-14T00:00:00Z" })).toBe("delivered");
  });
  it("uses the stored three-business-day deadline for attention and countdowns", () => {
    const now = Date.parse("2026-12-14T12:00:00Z");
    expect(shippingStage({ prep_status: "packed", shipping_due_at: "2026-12-13T12:00:00Z" }, now)).toBe("attention");
    expect(shippingDeadlineLabel("2026-12-15T12:00:00Z", now)).toBe("Ship within 1d 0h");
    expect(shippingDeadlineLabel("2026-12-13T12:00:00Z", now)).toBe("Overdue by 1d 0h");
  });
  it("carries no named-account scanning exception outside Team Testing", () => {
    expect(scopedOwnerCanScan(SMART_SCAN_TEST_OWNER, SMART_SCAN_TEST_ORDER)).toBe(false);
    expect(scopedOwnerCanScan(SMART_SCAN_TEST_OWNER, "00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(scopedOwnerCanScan("00000000-0000-0000-0000-000000000000", SMART_SCAN_TEST_ORDER)).toBe(false);
  });
});

describe("Private package photo viewer", () => {
  it("keeps bytes visible only for the viewer they were loaded for", () => { expect(smartScanPhotoForViewer("buyer-a", "buyer-a")).toBe(true); expect(smartScanPhotoForViewer("buyer-b", "buyer-a")).toBe(false); expect(smartScanPhotoForViewer(null, "buyer-a")).toBe(false); });
});
