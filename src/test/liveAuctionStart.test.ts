import { describe, expect, it, vi } from "vitest";
import { launchQueuedAuction, reserveReadyAuctionStart } from "@/lib/liveAuctionStart";

describe("broadcast-checked auction entry paths", () => {
  it("refuses a scan start and releases its lock when the broadcast is disconnected", async () => {
    const release = vi.fn();
    expect(await reserveReadyAuctionStart(() => true, async () => false, release)).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });
  it("does not check or start another round while a start or running round holds the lock", async () => {
    const ready = vi.fn(async () => true), release = vi.fn();
    expect(await reserveReadyAuctionStart(() => false, ready, release)).toBe(false);
    expect(ready).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });
  it("retains the lock for a connected round, including an already reserved voice start", async () => {
    const reserve = vi.fn(() => true), release = vi.fn();
    expect(await reserveReadyAuctionStart(reserve, async () => true, release)).toBe(true);
    expect(await reserveReadyAuctionStart(reserve, async () => true, release, true)).toBe(true);
    expect(reserve).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
  });
  it("releases the start lock when the readiness call throws", async () => {
    const release = vi.fn();
    expect(await reserveReadyAuctionStart(() => true, async () => { throw new Error("offline"); }, release)).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });
  it("keeps a refused voice-triggered card queued", async () => {
    const mark = vi.fn();
    expect(await launchQueuedAuction(async () => false, mark)).toBe(false);
    expect(mark).not.toHaveBeenCalled();
  });
  it("marks a voice-triggered card launched only after a successful round write", async () => {
    const events: string[] = [];
    expect(await launchQueuedAuction(async () => { events.push("round saved"); return true; }, async () => { events.push("queue live"); })).toBe(true);
    expect(events).toEqual(["round saved", "queue live"]);
  });
  it("never marks a queue card launched when the round write throws", async () => {
    const mark = vi.fn();
    await expect(launchQueuedAuction(async () => { throw new Error("write failed"); }, mark)).rejects.toThrow("write failed");
    expect(mark).not.toHaveBeenCalled();
  });
});