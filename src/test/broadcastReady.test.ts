import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { broadcastReadiness, inputIdFromPlayback, providerSaysConnected, type ReadinessDeps } from "@/lib/broadcastReady.server";

const HLS = "https://customer-l18dl8uue4kk5i1f.cloudflarestream.com/0123456789abcdef0123456789abcdef/manifest/video.m3u8";
const show = { seller_id: "host", status: "live", mode: "auction", cf_playback_hls: HLS };
const deps = (over: Partial<ReadinessDeps> = {}): ReadinessDeps => ({
  show: async () => show,
  provider: async () => ({ ok: true, status: 200, body: { result: { enabled: true, status: { current: { state: "connected" } } } } }),
  ...over,
});

describe("no auction round before the broadcast is established (server answer)", () => {
  it("is ready only when the video service reports the broadcast connected", async () => {
    expect(await broadcastReadiness("host", "s", deps())).toEqual({ ready: true, source: "provider" });
    for (const state of [null, "client_disconnect", "failed_to_connect", "reconnecting"]) {
      const provider = async () => ({ ok: true, status: 200, body: { result: { enabled: true, status: state ? { current: { state } } : null } } });
      expect(await broadcastReadiness("host", "s", deps({ provider })), String(state)).toEqual({ ready: false, reason: "not_connected" });
    }
    expect(providerSaysConnected({ result: { enabled: false, status: { current: { state: "connected" } } } })).toBe(false);
  });

  it("answers only the show's own host, and only for a live sale show", async () => {
    expect(await broadcastReadiness("someone-else", "s", deps())).toEqual({ ready: false, reason: "not_host" });
    expect(await broadcastReadiness("host", "s", deps({ show: async () => null }))).toEqual({ ready: false, reason: "not_host" });
    expect(await broadcastReadiness("host", "s", deps({ show: async () => ({ ...show, status: "ended" }) }))).toEqual({ ready: false, reason: "not_live" });
    expect(await broadcastReadiness("host", "s", deps({ show: async () => ({ ...show, mode: "show_off" }) }))).toEqual({ ready: false, reason: "not_live" });
  });

  it("does not guess when the video service is unreachable", async () => {
    expect(await broadcastReadiness("host", "s", deps({ provider: async () => { throw new Error("timeout"); } }))).toEqual({ ready: null, reason: "provider_unavailable" });
    expect(await broadcastReadiness("host", "s", deps({ provider: async () => ({ ok: false, status: 503, body: null }) }))).toEqual({ ready: null, reason: "provider_unavailable" });
    expect(await broadcastReadiness("host", "s", deps({ provider: async () => ({ ok: false, status: 404, body: null }) }))).toEqual({ ready: false, reason: "not_connected" });
  });

  it("reads the broadcast only from a genuine playback address", () => {
    expect(inputIdFromPlayback(HLS)).toBe("0123456789abcdef0123456789abcdef");
    expect(inputIdFromPlayback("https://evil.example/0123456789abcdef0123456789abcdef/manifest/video.m3u8")).toBeNull();
    expect(inputIdFromPlayback(null)).toBeNull();
  });
});
