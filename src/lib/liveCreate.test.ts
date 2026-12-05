import { describe, expect, it } from "vitest";
import { createShow } from "./liveCreate";

describe("creating a show", () => {
  it("sends the show with an id chosen up front and returns that id without reading the row back", async () => {
    const sent: Record<string, unknown>[] = [];
    const r = await createShow(async (row) => { sent.push(row); return { error: null }; }, { seller_id: "s-1", title: "Friday show" }, () => "id-123");
    expect(sent).toEqual([{ seller_id: "s-1", title: "Friday show", id: "id-123" }]);
    expect(r).toEqual({ data: { id: "id-123" }, error: null });
  });
  it("reports a refused creation and returns no id", async () => {
    const r = await createShow(async () => ({ error: { message: "not allowed", code: "42501" } }), { title: "x" }, () => "id-9");
    expect(r).toEqual({ data: null, error: { message: "not allowed", code: "42501" } });
  });
  it("gives every show its own id", async () => {
    const ids = await Promise.all([1, 2, 3].map(() => createShow(async () => ({ error: null }), {})));
    expect(new Set(ids.map((x) => x.data?.id)).size).toBe(3);
  });
});
