import { beforeEach, describe, expect, it } from "vitest";
import { backgroundAudioAllowed, liveSession, miniPlayerAllowed, miniPlayerCompactOn } from "./liveSession";

const show = { streamId: "s1", hlsUrl: "https://customer-abc.cloudflarestream.com/0123456789abcdef0123456789abcdef/manifest/video.m3u8", title: "Friday cards" };

describe("one playback session for a show", () => {
  beforeEach(() => liveSession.close());

  it("keeps the same session, sound choice and camera when the buyer leaves the show page and comes back", () => {
    liveSession.open(show);
    liveSession.setPage({ muted: false, focus: { x: 0.5, y: 0, w: 0.5, h: 1 } });
    const first = liveSession.get().session;
    liveSession.leavePage();
    expect(liveSession.get()).toMatchObject({ onPage: false, muted: false, focus: { x: 0.5, y: 0, w: 0.5, h: 1 } });
    expect(liveSession.get().session).toBe(first); // same object: the player is not restarted
    liveSession.open({ ...show });
    expect(liveSession.get().session).toBe(first);
    expect(liveSession.get()).toMatchObject({ onPage: true, muted: false });
  });

  it("starts a different show muted with the seller's own layout", () => {
    liveSession.open(show);
    liveSession.setPage({ muted: false, focus: { x: 0, y: 0, w: 0.5, h: 1 } });
    liveSession.open({ ...show, streamId: "s2" });
    expect(liveSession.get()).toMatchObject({ muted: true, focus: null });
    expect(liveSession.get().session?.streamId).toBe("s2");
  });

  it("keeps Audio-Only for the same show while browsing, and starts every other show with video", () => {
    liveSession.open(show);
    expect(liveSession.get().audioOnly).toBe(false); // video is the default
    liveSession.setAudioOnly(true);
    liveSession.leavePage();
    liveSession.open({ ...show });
    expect(liveSession.get().audioOnly).toBe(true);
    liveSession.setAudioOnly(false); // the viewer can switch back at any time
    expect(liveSession.get().audioOnly).toBe(false);
    liveSession.setAudioOnly(true);
    liveSession.open({ ...show, streamId: "s2" });
    expect(liveSession.get().audioOnly).toBe(false);
    liveSession.setAudioOnly(true);
    liveSession.close();
    expect(liveSession.get().audioOnly).toBe(false);
  });

  it("stops completely when closed", () => {
    liveSession.open(show);
    liveSession.close();
    expect(liveSession.get().session).toBeNull();
  });

  it("floats only away from the show itself, broadcasting and sign-in, and shrinks on payment pages", () => {
    expect(miniPlayerAllowed("/marketplace", "s1")).toBe(true);
    expect(miniPlayerAllowed("/@someone", "s1")).toBe(true);
    expect(miniPlayerAllowed("/live/s1", "s1")).toBe(false);
    expect(miniPlayerAllowed("/live/other", "s1")).toBe(false); // opening another show never plays two at once
    expect(miniPlayerAllowed("/sell", "s1")).toBe(false);
    expect(miniPlayerAllowed("/auth", "s1")).toBe(false);
    expect(miniPlayerAllowed("/marketplace", null)).toBe(false);
    expect(miniPlayerCompactOn("/cart")).toBe(true);
    expect(miniPlayerCompactOn("/bazaar/checkout")).toBe(true);
    expect(miniPlayerCompactOn("/marketplace")).toBe(false);
  });

  it("allows background sound unless the buyer turned it off on this device", () => {
    expect(backgroundAudioAllowed({ getItem: () => null })).toBe(true);
    expect(backgroundAudioAllowed({ getItem: () => "off" })).toBe(false);
    expect(backgroundAudioAllowed(null)).toBe(true);
  });
});
