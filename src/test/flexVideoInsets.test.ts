import { describe, expect, it } from "vitest";
import { chatStripHeight, flexVideoInsets, minVideoHeight, roomDevice, stackedRoom, videoInsets } from "@/lib/liveRoomLayout";

describe("Flex picture box", () => {
  it("sits beside the chat column and above the controls on a computer, like the Auction Live host's", () => {
    const flex = flexVideoInsets({ stacked: false, side: 320, panelH: 150, device: "desktop", viewportH: 851 });
    expect(flex).toEqual({ top: 0, left: 0, right: 320, bottom: 150 });
    expect(flex).toEqual(videoInsets({ boxed: true, stacked: false, side: 320, strip: 0, panelH: 150 }));
  });
  it("uses the full width on a phone and never shrinks the picture below its least height", () => {
    const flex = flexVideoInsets({ stacked: true, side: 0, panelH: 700, device: "phone", viewportH: 844 });
    expect(flex.right).toBe(0);
    expect(844 - flex.bottom).toBeGreaterThanOrEqual(minVideoHeight("phone", 844));
  });
  it("leaves the Auction Live boxes as they were", () => {
    expect(videoInsets({ boxed: false, stacked: false, side: 320, strip: 0, panelH: 150 })).toEqual({ top: 0, left: 0, right: 0, bottom: 0 });
    expect(videoInsets({ boxed: true, stacked: true, side: 0, strip: 180, panelH: 150 })).toEqual({ top: 0, left: 0, right: 0, bottom: 330 });
  });
  it.each([[390, 844], [820, 1180], [1180, 820], [1435, 851]])("%sx%s: chat occupies its own space, like Auction Live", (w, h) => {
    const device = roomDevice(w, h), stacked = stackedRoom(device);
    for (const mode of ["compact", "expanded", "hidden"] as const) {
      const strip = chatStripHeight({ mode, device, viewportH: h, panelH: 190 });
      const flex = flexVideoInsets({ stacked, side: stacked ? 0 : 320, panelH: 190, device, viewportH: h, strip });
      expect(flex).toEqual(videoInsets({ boxed: true, stacked, side: stacked ? 0 : 320, panelH: 190, strip }));
      expect(h - flex.bottom).toBeGreaterThanOrEqual(minVideoHeight(device, h));
    }
  });
});
