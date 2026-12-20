/**
 * Measurements of a live broadcast, read from the browser's own connection statistics. They are what the host's
 * and the viewer's devices really did in the last few seconds; nothing here is assumed or simulated.
 */

/** Decides which screen refreshes draw a frame, so the picture is drawn at the broadcast rate and no faster. */
export function createFramePacer(fps: number): (now: number) => boolean {
  const interval = 1000 / fps;
  let due = -Infinity;
  return (now) => {
    // Two milliseconds of tolerance: a 60 Hz screen reports refreshes a fraction early or late.
    if (now < due - 2) return false;
    // Keep the average rate exact on screens whose refresh is not a multiple of it; never try to catch up after a stall.
    due = due + interval > now ? due + interval : now + interval;
    return true;
  };
}

export type SendSample = { at: number; framesEncoded: number; bytesSent: number; encodeSeconds: number; rttMs: number | null; limitation: string | null; width: number | null; height: number | null; lostFraction: number | null };
export type ReceiveSample = { at: number; framesDecoded: number; framesDropped: number; bytesReceived: number; decodeSeconds: number; bufferSeconds: number; bufferFrames: number; freezes: number; freezeSeconds: number; rttMs: number | null; packetsLost: number; packetsReceived: number; width: number | null; height: number | null };

export type SendSummary = { fps: number; kbps: number; encodeMs: number | null; rttMs: number | null; limitation: string | null; lostPct: number | null; size: string | null; sendDelayMs: number | null };
export type ReceiveSummary = { fps: number; kbps: number; droppedPct: number; freezes: number; freezeSeconds: number; bufferMs: number | null; decodeMs: number | null; rttMs: number | null; lostPct: number; size: string | null; receiveDelayMs: number | null };

const per = (total: number, count: number) => (count > 0 ? total / count : null);
const round = (value: number, digits = 0) => { const f = 10 ** digits; return Math.round(value * f) / f; };

/** What the host's device sent between two readings. Null until two readings a moment apart exist. */
export function summarizeSend(prev: SendSample | null, cur: SendSample, targetFps: number): SendSummary | null {
  if (!prev || cur.at <= prev.at || cur.framesEncoded < prev.framesEncoded) return null;
  const seconds = (cur.at - prev.at) / 1000;
  const frames = cur.framesEncoded - prev.framesEncoded;
  const encode = per((cur.encodeSeconds - prev.encodeSeconds) * 1000, frames);
  // One frame of drawing and capture, the encoder, and half the round trip to the video service.
  const sendDelay = encode === null || cur.rttMs === null ? null : 1000 / targetFps + encode + cur.rttMs / 2;
  return {
    fps: round(frames / seconds, 1),
    kbps: round(((cur.bytesSent - prev.bytesSent) * 8) / seconds / 1000),
    encodeMs: encode === null ? null : round(encode, 1),
    rttMs: cur.rttMs === null ? null : round(cur.rttMs),
    limitation: cur.limitation && cur.limitation !== "none" ? cur.limitation : null,
    lostPct: cur.lostFraction === null ? null : round(cur.lostFraction * 100, 1),
    size: cur.width && cur.height ? `${cur.width}x${cur.height}` : null,
    sendDelayMs: sendDelay === null ? null : round(sendDelay),
  };
}

/** What the viewer's device received and showed between two readings. */
export function summarizeReceive(prev: ReceiveSample | null, cur: ReceiveSample): ReceiveSummary | null {
  if (!prev || cur.at <= prev.at || cur.framesDecoded < prev.framesDecoded) return null;
  const seconds = (cur.at - prev.at) / 1000;
  const decoded = cur.framesDecoded - prev.framesDecoded;
  const dropped = Math.max(0, cur.framesDropped - prev.framesDropped);
  const buffer = per((cur.bufferSeconds - prev.bufferSeconds) * 1000, cur.bufferFrames - prev.bufferFrames);
  const decode = per((cur.decodeSeconds - prev.decodeSeconds) * 1000, decoded);
  const lost = Math.max(0, cur.packetsLost - prev.packetsLost);
  const got = Math.max(0, cur.packetsReceived - prev.packetsReceived);
  const receiveDelay = buffer === null || cur.rttMs === null ? null : buffer + (decode ?? 0) + cur.rttMs / 2;
  return {
    fps: round(decoded / seconds, 1),
    kbps: round(((cur.bytesReceived - prev.bytesReceived) * 8) / seconds / 1000),
    droppedPct: decoded + dropped > 0 ? round((dropped / (decoded + dropped)) * 100, 1) : 0,
    freezes: Math.max(0, cur.freezes - prev.freezes),
    freezeSeconds: round(Math.max(0, cur.freezeSeconds - prev.freezeSeconds), 1),
    bufferMs: buffer === null ? null : round(buffer),
    decodeMs: decode === null ? null : round(decode, 1),
    rttMs: cur.rttMs === null ? null : round(cur.rttMs),
    lostPct: lost + got > 0 ? round((lost / (lost + got)) * 100, 1) : 0,
    size: cur.width && cur.height ? `${cur.width}x${cur.height}` : null,
    receiveDelayMs: receiveDelay === null ? null : round(receiveDelay),
  };
}

type StatsSource = Pick<RTCPeerConnection, "getStats">;
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const maybe = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function pairRtt(report: RTCStatsReport): number | null {
  let rtt: number | null = null;
  report.forEach((s: Record<string, unknown>) => {
    if (s["type"] === "candidate-pair" && (s["nominated"] === true || s["selected"] === true) && s["state"] === "succeeded") {
      const value = maybe(s["currentRoundTripTime"]);
      if (value !== null) rtt = value * 1000;
    }
  });
  return rtt;
}

export async function readSendSample(pc: StatsSource): Promise<SendSample | null> {
  const report = await pc.getStats();
  let out: Record<string, unknown> | null = null;
  let remote: Record<string, unknown> | null = null;
  report.forEach((s: Record<string, unknown>) => {
    if (s["type"] === "outbound-rtp" && s["kind"] === "video") out = s;
    if (s["type"] === "remote-inbound-rtp" && s["kind"] === "video") remote = s;
  });
  if (!out) return null;
  const o = out as Record<string, unknown>;
  const r = remote as Record<string, unknown> | null;
  const remoteRtt = r ? maybe(r["roundTripTime"]) : null;
  return {
    at: Date.now(), framesEncoded: num(o["framesEncoded"]), bytesSent: num(o["bytesSent"]), encodeSeconds: num(o["totalEncodeTime"]),
    rttMs: remoteRtt !== null ? remoteRtt * 1000 : pairRtt(report),
    limitation: typeof o["qualityLimitationReason"] === "string" ? (o["qualityLimitationReason"] as string) : null,
    width: maybe(o["frameWidth"]), height: maybe(o["frameHeight"]), lostFraction: r ? maybe(r["fractionLost"]) : null,
  };
}

export async function readReceiveSample(pc: StatsSource): Promise<ReceiveSample | null> {
  const report = await pc.getStats();
  let inbound: Record<string, unknown> | null = null;
  report.forEach((s: Record<string, unknown>) => { if (s["type"] === "inbound-rtp" && s["kind"] === "video") inbound = s; });
  if (!inbound) return null;
  const i = inbound as Record<string, unknown>;
  return {
    at: Date.now(), framesDecoded: num(i["framesDecoded"]), framesDropped: num(i["framesDropped"]), bytesReceived: num(i["bytesReceived"]),
    decodeSeconds: num(i["totalDecodeTime"]), bufferSeconds: num(i["jitterBufferDelay"]), bufferFrames: num(i["jitterBufferEmittedCount"]),
    freezes: num(i["freezeCount"]), freezeSeconds: num(i["totalFreezesDuration"]), rttMs: pairRtt(report),
    packetsLost: num(i["packetsLost"]), packetsReceived: num(i["packetsReceived"]), width: maybe(i["frameWidth"]), height: maybe(i["frameHeight"]),
  };
}

/** One line per measurement, for the on-screen readout. */
export function sendLines(s: SendSummary, timings: { cameraStartMs: number | null; connectMs: number | null; reconnects: number }): string[] {
  return [
    `Sending: ${s.fps} frames/s, ${s.kbps} kbps${s.size ? `, ${s.size}` : ""}`,
    `Delay added on this device: ${s.sendDelayMs === null ? "—" : `about ${s.sendDelayMs} ms`}${s.rttMs === null ? "" : ` (network round trip ${s.rttMs} ms)`}`,
    `Quality limited by: ${s.limitation === "cpu" ? "this device's processor" : s.limitation === "bandwidth" ? "the internet connection" : s.limitation ?? "nothing"}${s.lostPct === null ? "" : `, ${s.lostPct}% lost on the way`}`,
    `Camera start: ${timings.cameraStartMs === null ? "—" : `${timings.cameraStartMs} ms`} · Broadcast connected in: ${timings.connectMs === null ? "—" : `${timings.connectMs} ms`} · Reconnections: ${timings.reconnects}`,
  ];
}

export function receiveLines(s: ReceiveSummary, firstFrameMs: number | null, reconnects: number): string[] {
  return [
    `Receiving: ${s.fps} frames/s, ${s.kbps} kbps${s.size ? `, ${s.size}` : ""}`,
    `Delay added on this device: ${s.receiveDelayMs === null ? "—" : `about ${s.receiveDelayMs} ms`}${s.rttMs === null ? "" : ` (network round trip ${s.rttMs} ms)`}`,
    `Dropped frames: ${s.droppedPct}% · Freezes: ${s.freezes}${s.freezeSeconds > 0 ? ` (${s.freezeSeconds} s)` : ""} · Lost on the way: ${s.lostPct}%`,
    `First picture after: ${firstFrameMs === null ? "—" : `${firstFrameMs} ms`} · Reconnections: ${reconnects}`,
  ];
}
