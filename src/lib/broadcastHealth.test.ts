import { describe, expect, it } from "vitest";
import { BROADCAST_DOWN_CONFIRM_MS, BROADCAST_HEARTBEAT_MS, broadcastReport, shouldSendReport, type BroadcastInput } from "./broadcastHealth";

const host: BroadcastInput = { isHost: true, showLive: true, sellsItems: true, externalEncoder: false, browserBroadcast: true, publishState: "live", reconnectingForMs: 0 };

describe("host broadcast reports that pause new bids", () => {
  it("a viewer never reports, whatever their own connection does", () => {
    expect(broadcastReport({ ...host, isHost: false, publishState: "reconnecting", reconnectingForMs: 60_000 })).toBeNull();
  });
  it("the host reports up while the broadcast is live", () => { expect(broadcastReport(host)).toBe("up"); });
  it("a brief reconnect is not reported; a confirmed one is reported down", () => {
    expect(broadcastReport({ ...host, publishState: "reconnecting", reconnectingForMs: BROADCAST_DOWN_CONFIRM_MS - 1 })).toBeNull();
    expect(broadcastReport({ ...host, publishState: "reconnecting", reconnectingForMs: BROADCAST_DOWN_CONFIRM_MS })).toBe("down");
  });
  it("an outside encoder is reported as not tracked, so its show is never paused", () => {
    expect(broadcastReport({ ...host, externalEncoder: true, browserBroadcast: false, publishState: "idle" })).toBe("untracked");
  });
  it("nothing is reported before the broadcast starts, after the show stops, or for a show that sells nothing", () => {
    expect(broadcastReport({ ...host, publishState: "connecting" })).toBeNull();
    expect(broadcastReport({ ...host, showLive: false })).toBeNull();
    expect(broadcastReport({ ...host, sellsItems: false })).toBeNull();
  });
  it("a change is sent at once and an unchanged state only as a heartbeat", () => {
    expect(shouldSendReport("down", "up", 0)).toBe(true);
    expect(shouldSendReport("up", "up", BROADCAST_HEARTBEAT_MS - 1)).toBe(false);
    expect(shouldSendReport("up", "up", BROADCAST_HEARTBEAT_MS)).toBe(true);
  });
});
