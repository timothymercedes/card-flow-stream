import { describe, expect, it } from "vitest";
import { playbackHlsUrl } from "../../supabase/functions/create-stream-input/playback";
import { parseProvisionedLiveInput } from "@/lib/liveProvisioning";
import { whepUrlFromHls } from "@/lib/whepPlayback";

const id = "0b5680fb5ad0175ae9c1ffaa3d9c69a7";
const account = "1eee135cba4499f0dc5dbc8d91f4d2cf";
const host = "customer-l18dl8uue4kk5i1f.cloudflarestream.com";
const provider = { webRTC: { url: `https://${host}/secretsecretsecret/webRTC/publish` }, webRTCPlayback: { url: `https://${host}/${id}/webRTC/play` } };

describe("viewer playback address", () => {
  it("comes from Cloudflare's own address, so viewers reach the address the broadcast is on", () => {
    const hls = playbackHlsUrl(provider, id);
    expect(hls).toBe(`https://${host}/${id}/manifest/video.m3u8`);
    expect(whepUrlFromHls(hls)).toBe(provider.webRTCPlayback.url);
    expect(hls).not.toContain(account);
  });
  it("falls back to the broadcast address when Cloudflare names no playback address", () => {
    expect(playbackHlsUrl({ webRTC: provider.webRTC }, id)).toBe(`https://${host}/${id}/manifest/video.m3u8`);
  });
  it("gives no address rather than a guessed one", () => {
    expect(playbackHlsUrl({}, id)).toBeNull();
    expect(playbackHlsUrl({ webRTC: { url: "https://example.test/x/webRTC/publish" } }, id)).toBeNull();
    expect(playbackHlsUrl({ webRTC: provider.webRTC, webRTCPlayback: { url: `https://customer-otheraccount1234.cloudflarestream.com/${id}/webRTC/play` } }, id)).toBeNull();
    expect(playbackHlsUrl(provider, "not-an-id")).toBeNull();
  });
  it("the app corrects a playback address that is not where the broadcast goes (the Dec 17 failure)", () => {
    const base = { live_input_id: id, rtmps_url: "rtmps://live.cloudflare.com:443/live/", stream_key: "k", whip_url: provider.webRTC.url };
    const wrong = `https://customer-${account}.cloudflarestream.com/${id}/manifest/video.m3u8`;
    expect(parseProvisionedLiveInput({ ...base, hls_url: wrong }).hls_url).toBe(`https://${host}/${id}/manifest/video.m3u8`);
    expect(parseProvisionedLiveInput({ ...base, hls_url: `https://${host}/${id}/manifest/video.m3u8` }).hls_url).toContain(host);
    expect(() => parseProvisionedLiveInput({ ...base, whip_url: "https://example.test/s/webRTC/publish", hls_url: wrong })).toThrow();
  });
});
