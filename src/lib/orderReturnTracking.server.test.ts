import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ complete: vi.fn() }));
vi.mock("./orderReturnRefund.server", () => ({ completeOrderReturnRefund: mocks.complete }));
import { recoverOrderReturnTracking } from "./orderReturnTracking.server";

describe("return refund recovery", () => {
  it("retries delivered and refund-pending cases without another carrier notification", async () => {
    mocks.complete.mockResolvedValue({ ok: true, refundId: "re_1", refundCents: 9000 });
    const statuses: string[][] = [];
    const rows = ["delivered", "refund_pending"].map((status) => ({ id: status, status, label_shipment_id: "shp_1", label_tracking_number: "trk_1", return_delivered_at: "2026-12-30T01:00:00Z" }));
    const q: any = { select: () => q, in: (_: string, values: string[]) => { statuses.push(values); return q; }, not: () => q, order: () => q, limit: async () => ({ data: rows, error: null }) };
    const read = vi.fn();
    const result = await recoverOrderReturnTracking({ from: () => q }, {}, { read });
    expect(statuses[0]).toEqual(expect.arrayContaining(["delivered", "refund_pending"]));
    expect(mocks.complete.mock.calls.map(([, id]) => id)).toEqual(["delivered", "refund_pending"]);
    expect(read).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, checked: 2, applied: 2, failed: 0 });
  });
});