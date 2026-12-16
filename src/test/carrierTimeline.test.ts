import { describe, expect, it } from "vitest";
import { carrierTimeline, formatDelay } from "@/lib/carrierTimeline";

const accept = { id: "e3", tracking_status: "TRANSIT", location: "Buffalo, NY, US", message: "USPS IN POSSESSION OF ITEM", created_at: "2026-12-14T14:15:12.110Z", raw: { status_date: "2026-12-14T13:49:32Z" } };

describe("carrier timeline keeps three separate times", () => {
  it("uses the carrier's own scan time, the first received update and the recorded time", () => {
    const [e] = carrierTimeline([accept], [{ tracking_status: "TRANSIT", received_at: "2026-12-14T14:15:12.051Z" }, { tracking_status: "TRANSIT", received_at: "2026-12-14T13:52:22.877Z" }]);
    expect(e?.carrierAt).toBe("2026-12-14T13:49:32.000Z");
    expect(e?.receivedAt).toBe("2026-12-14T13:52:22.877Z");
    expect(formatDelay(e?.receiveDelayMs ?? null)).toBe("2 min 51 s");
    expect(formatDelay(e?.processDelayMs ?? null)).toBe("25 min 40 s");
  });
  it("never invents a carrier time or a latency", () => {
    const [e] = carrierTimeline([{ ...accept, raw: {} }], []);
    expect(e?.carrierAt).toBeNull();
    expect(e?.receivedAt).toBeNull();
    expect(formatDelay(e?.processDelayMs ?? null)).toBe("—");
  });
  it("leaves out non-carrier rows", () => {
    expect(carrierTimeline([{ ...accept, tracking_status: null }], [])).toEqual([]);
  });
});
