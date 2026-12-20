import { describe, expect, it } from "vitest";
import { createFramePacer, summarizeReceive, summarizeSend, type ReceiveSample, type SendSample } from "./liveStats";

const drawn = (hz: number, seconds: number) => {
  const pace = createFramePacer(30);
  let count = 0;
  for (let t = 0; t < seconds * 1000; t += 1000 / hz) if (pace(t)) count += 1;
  return count / seconds;
};

describe("frame pacing", () => {
  it("draws 30 frames a second on 60, 75, 120 and 144 Hz screens", () => {
    for (const hz of [60, 75, 120, 144]) expect(drawn(hz, 10)).toBeGreaterThan(29);
    for (const hz of [60, 75, 120, 144]) expect(drawn(hz, 10)).toBeLessThanOrEqual(30.2);
  });
  it("never draws more often than the screen refreshes", () => { expect(drawn(24, 10)).toBeLessThanOrEqual(24.2); });
  it("does not burst after a stall", () => {
    const pace = createFramePacer(30);
    pace(0);
    const burst = [5000, 5005, 5010, 5016].filter((t) => pace(t)).length;
    expect(burst).toBe(1);
  });
});

const send = (over: Partial<SendSample>): SendSample => ({ at: 0, framesEncoded: 0, bytesSent: 0, encodeSeconds: 0, rttMs: 40, limitation: "none", width: 1280, height: 720, lostFraction: 0, ...over });
const receive = (over: Partial<ReceiveSample>): ReceiveSample => ({ at: 0, framesDecoded: 0, framesDropped: 0, bytesReceived: 0, decodeSeconds: 0, bufferSeconds: 0, bufferFrames: 0, freezes: 0, freezeSeconds: 0, rttMs: 60, packetsLost: 0, packetsReceived: 0, width: 1280, height: 720, ...over });

describe("broadcast measurements", () => {
  it("needs two readings and reports rate, bitrate and the delay this device adds", () => {
    expect(summarizeSend(null, send({}), 30)).toBeNull();
    const s = summarizeSend(send({}), send({ at: 2000, framesEncoded: 60, bytesSent: 500_000, encodeSeconds: 0.3 }), 30);
    expect(s).toMatchObject({ fps: 30, kbps: 2000, encodeMs: 5, rttMs: 40, limitation: null, size: "1280x720" });
    // one frame (33 ms) + encoder (5 ms) + half the round trip (20 ms)
    expect(s?.sendDelayMs).toBe(58);
  });
  it("names what limits quality and never invents a delay without a network figure", () => {
    const s = summarizeSend(send({}), send({ at: 1000, framesEncoded: 20, encodeSeconds: 0.2, limitation: "bandwidth", rttMs: null }), 30);
    expect(s?.limitation).toBe("bandwidth");
    expect(s?.sendDelayMs).toBeNull();
  });
  it("reports dropped frames, freezes and the viewer's own delay", () => {
    const r = summarizeReceive(receive({}), receive({ at: 2000, framesDecoded: 57, framesDropped: 3, bytesReceived: 250_000, decodeSeconds: 0.114, bufferSeconds: 5.7, bufferFrames: 57, freezes: 1, freezeSeconds: 0.4, packetsLost: 5, packetsReceived: 495 }));
    expect(r).toMatchObject({ fps: 28.5, kbps: 1000, droppedPct: 5, freezes: 1, freezeSeconds: 0.4, bufferMs: 100, decodeMs: 2, lostPct: 1 });
    // buffer (100 ms) + decoder (2 ms) + half the round trip (30 ms)
    expect(r?.receiveDelayMs).toBe(132);
  });
  it("ignores a reading from a new connection whose counters started again", () => {
    expect(summarizeReceive(receive({ at: 1000, framesDecoded: 500 }), receive({ at: 2000, framesDecoded: 10 }))).toBeNull();
  });
});
