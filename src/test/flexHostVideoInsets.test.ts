import { describe, expect, it } from "vitest";
import { flexHostVideoInsets, minVideoHeight, videoInsets } from "@/lib/liveRoomLayout";

describe("Flex host picture box", () => {
  it("sits beside the chat column and above the controls on a computer, like the Auction Live host's", () => {
    const flex = flexHostVideoInsets({ stacked: false, side: 320, panelH: 150, device: "desktop", viewportH: 851 });
    expect(flex).toEqual({ top: 0, left: 0, right: 320, bottom: 150 });
    expect(flex).toEqual(videoInsets({ boxed: true, stacked: false, side: 320, strip: 0, panelH: 150 }));
  });
  it("uses the full width on a phone and never shrinks the picture below its least height", () => {
    const flex = flexHostVideoInsets({ stacked: true, side: 0, panelH: 700, device: "phone", viewportH: 844 });
    expect(flex.right).toBe(0);
    expect(844 - flex.bottom).toBeGreaterThanOrEqual(minVideoHeight("phone", 844));
  });
  it("leaves the Auction Live boxes as they were", () => {
    expect(videoInsets({ boxed: false, stacked: false, side: 320, strip: 0, panelH: 150 })).toEqual({ top: 0, left: 0, right: 0, bottom: 0 });
    expect(videoInsets({ boxed: true, stacked: true, side: 0, strip: 180, panelH: 150 })).toEqual({ top: 0, left: 0, right: 0, bottom: 330 });
  });
});
