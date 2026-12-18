import { describe, expect, it } from "vitest";
import { broadcastElsewhereFrom, broadcastsFromThisDevice, companionDecision, rememberBroadcastDevice, sellerCameraName } from "./liveCompanion";

describe("Companion Mode", () => {
  const base = { browserHost: true, broadcastsHere: false, status: "live", elsewhere: "unknown" as const };
  it("starts nothing on a second device while the answer is pending", () => expect(companionDecision(base)).toBe("pending"));
  it("becomes a companion when another device is broadcasting the show", () => expect(companionDecision({ ...base, elsewhere: "yes" })).toBe("companion"));
  it("broadcasts as before when nothing is connected, so a crashed show can be recovered", () => expect(companionDecision({ ...base, elsewhere: "no" })).toBe("host"));
  it("the broadcasting device stays the host after a reload", () => expect(companionDecision({ ...base, broadcastsHere: true, elsewhere: "yes" })).toBe("host"));
  it("a show that is not live yet is started normally", () => expect(companionDecision({ ...base, status: "scheduled", elsewhere: "yes" })).toBe("host"));
  it("viewers and OBS shows are never companions", () => expect(companionDecision({ ...base, browserHost: false, elsewhere: "yes" })).toBe("host"));
  it("remembers the broadcasting device per show", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    expect(broadcastsFromThisDevice("a", store)).toBe(false);
    rememberBroadcastDevice("a", store);
    expect(broadcastsFromThisDevice("a", store)).toBe(true);
    expect(broadcastsFromThisDevice("b", store)).toBe(false);
    expect(broadcastsFromThisDevice("a", null)).toBe(false);
  });
});

describe("the video service's answer", () => {
  it("a connected broadcast means another device is broadcasting", () => expect(broadcastElsewhereFrom({ ready: true, source: "provider" })).toBe("yes"));
  it("nothing connected lets this device broadcast", () => expect(broadcastElsewhereFrom({ ready: false, reason: "not_connected" })).toBe("no"));
  it("no answer never starts a second broadcast", () => expect(broadcastElsewhereFrom({ ready: null, reason: "provider_unavailable" })).toBe("yes"));
  it("a show with nothing to ask behaves as before", () => {
    expect(broadcastElsewhereFrom({ ready: true, source: "no_provider" })).toBe("no");
    expect(broadcastElsewhereFrom({ ready: false, reason: "not_live" })).toBe("no");
  });
});

describe("seller camera names", () => {
  it("drops the hardware identifier", () => expect(sellerCameraName("HD Pro Webcam C920 (046d:082d)", 1)).toBe("HD Pro Webcam C920"));
  it("never shows a bare identifier or an empty name", () => {
    expect(sellerCameraName("5f1d0c9a7b3e4d2f8a6c1e0b9d7f3a2c5e8b1d4f", 2)).toBe("Camera 2");
    expect(sellerCameraName("", 3)).toBe("Camera 3");
    expect(sellerCameraName(null, 1)).toBe("Camera 1");
  });
  it("keeps an ordinary name", () => expect(sellerCameraName("FaceTime HD Camera", 1)).toBe("FaceTime HD Camera"));
});
