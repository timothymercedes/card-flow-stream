import { describe, expect, it } from "vitest";
import Hls from "hls.js";
import { hlsLiveConfig } from "./hlsLiveConfig";

describe("live player settings", () => {
  it.each([false, true])("are accepted by the player (weak connection: %s)", (weak) => {
    let refusal = "";
    try { new Hls(hlsLiveConfig(weak)).destroy(); } catch (e) { refusal = (e as Error).message; }
    // Outside a browser the player may stop later for other reasons; it must never refuse these settings.
    expect(refusal).not.toMatch(/liveSync|liveMaxLatency|config/i);
  });
  it("is refused without the normal distance, which is why it is set", () => {
    const { liveSyncDurationCount: _omit, ...broken } = hlsLiveConfig(false);
    expect(() => new Hls(broken)).toThrow(/liveMaxLatencyDurationCount/);
  });
});
