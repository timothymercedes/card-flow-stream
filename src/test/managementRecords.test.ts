import { describe, expect, it } from "vitest";
import { arrangeRecords, recordDateKey, recordSearchText } from "@/lib/managementLists";
import { attentionOrder, type AttentionItem } from "@/lib/managementAttention";

const rows = Array.from({ length: 23 }, (_, i) => ({ id: `r${i + 1}`, member: { username: i === 16 ? "timmy013120" : `member${i + 1}` }, created_at: new Date(Date.UTC(2026, 11, 1 + i)).toISOString() }));

describe("management record lists", () => {
  it("shows ten records per page and keeps every record reachable", () => {
    const seen = [1, 2, 3].flatMap((page) => arrangeRecords(rows, { page }).rows.map((r) => r.id));
    expect(arrangeRecords(rows, { page: 1 }).rows).toHaveLength(10);
    expect(seen).toEqual(rows.map((r) => r.id));
    expect(arrangeRecords(rows, { page: 3 })).toMatchObject({ total: 23, from: 21, to: 23, pages: 3 });
  });
  it("keeps the screen's own priority order unless a date order is chosen", () => {
    expect(arrangeRecords(rows, {}).rows[0]?.id).toBe("r1");
    expect(arrangeRecords(rows, { sort: "newest" }).rows[0]?.id).toBe("r23");
    expect(arrangeRecords(rows, { sort: "oldest" }).rows[0]?.id).toBe("r1");
  });
  it("searches nested text and counts only the matches", () => {
    const found = arrangeRecords(rows, { query: "TIMMY013120" });
    expect(found.total).toBe(1);
    expect(found.rows[0]?.id).toBe("r17");
    expect(arrangeRecords(rows, { query: "nobody-here" })).toMatchObject({ total: 0, from: 0, to: 0, rows: [] });
  });
  it("clamps a page beyond the end to the last page", () => {
    expect(arrangeRecords(rows, { page: 99 }).current).toBe(3);
  });
  it("offers date ordering only when the records carry a date", () => {
    expect(recordDateKey(rows)).toBe("created_at");
    expect(recordDateKey([{ id: "a", status: "open" }])).toBeNull();
    expect(recordSearchText({ a: "Order", b: { c: 12 } })).toBe("order 12");
  });
});

describe("attention order", () => {
  const item = (key: string, count: number | null): AttentionItem => ({ key, label: key, count, tool: { key } as AttentionItem["tool"] });
  it("puts the largest queue first, keeps unknown counts listed and hides cleared queues", () => {
    expect(attentionOrder([item("a", 2), item("b", 0), item("c", null), item("d", 9)]).map((i) => i.key)).toEqual(["d", "a", "c"]);
  });
});
