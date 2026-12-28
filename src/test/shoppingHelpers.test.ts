import { describe, expect, it } from "vitest";
import { labelsReadyToPrint, pickRecommendations } from "@/lib/shoppingHelpers";

describe("related items", () => {
  it("never recommends the item being viewed, never repeats, respects the limit", () => {
    const items = ["a", "b", "b", "c", "d"].map((id) => ({ id }));
    expect(pickRecommendations(items, "a", 2).map((i) => i.id)).toEqual(["b", "c"]);
  });
});

describe("batch label printing", () => {
  it("includes only orders with a purchased label, skips cancelled orders and repeated label files", () => {
    const ready = labelsReadyToPrint([
      { id: "1", label_url: "https://labels.example/a.pdf", status: "pending" },
      { id: "2", label_url: null, status: "pending" },
      { id: "3", label_url: "https://labels.example/c.pdf", status: "cancelled" },
      { id: "4", label_url: "https://labels.example/a.pdf", status: "pending" },
      { id: "5", label_url: "javascript:alert(1)", status: "pending" },
      { id: "6", label_url: "https://labels.example/f.pdf", status: "shipped" },
    ]);
    expect(ready.map((o) => o.id)).toEqual(["1"]);
  });
  it("never offers verified, mailed, accepted or delivered labels in bulk tools", () => {
    const proof = [{ dropoff_scanned_at: "2026-12-26" }, { envelope_mailed_at: "2026-12-26" }, { first_scan_at: "2026-12-26" }, { status: "delivered" }];
    expect(labelsReadyToPrint(proof.map((p, i) => ({ id: String(i), label_url: `https://labels.example/${i}.pdf`, ...p })))).toEqual([]);
  });
});
