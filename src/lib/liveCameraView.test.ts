import { describe, expect, it } from "vitest";
import { cameraAt, cameraTiles, focusTransform, pictureBox, pointInPicture, publicCameraName, stageRects, zoomTransform } from "./liveCameraView";
import { defaultTileLayout } from "./studioSources";

const row = (key: string, label: string, x: number, w: number, extra: Record<string, unknown> = {}) => ({ source_key: key, label, source_type: "camera", x, y: 0, w, h: 1, z: 1, hidden: false, ...extra });

describe("buyer camera view", () => {
  it("shows the seller's camera names and never a device name or identifier", () => {
    expect(publicCameraName("Product Camera", 2)).toBe("Product Camera");
    expect(publicCameraName("Logitech BRIO (046d:085e)", 2)).toBe("Camera 2");
    expect(publicCameraName("FaceTime HD Camera", 1)).toBe("Camera 1");
    expect(publicCameraName("USB2.0 HD UVC WebCam", 3)).toBe("Camera 3");
    expect(publicCameraName(null, 1)).toBe("Camera 1");
    const tiles = cameraTiles([row("cam-11111111-aaaa", "Host Camera", 0, 0.5), row("cam-22222222-bbbb", "Integrated Webcam", 0.5, 0.5)]);
    expect(tiles.map((t) => t.name)).toEqual(["Host Camera", "Camera 2"]);
    // A row keyed by a device identifier (written by an older broadcast page) is ignored entirely.
    expect(cameraTiles([row("9f3c5a7be1d24c0f9f3c5a7be1d24c0f9f3c5a7be1d24c0f9f3c5a7be1d24c0f", "A", 0, 0.5), row("cam-22222222-bbbb", "B", 0.5, 0.5)])).toEqual([]);
  });

  it("offers nothing to pick for a single camera, and leaves out hidden cameras", () => {
    expect(cameraTiles([row("cam-11111111-aaaa", "Host", 0, 1)])).toEqual([]);
    expect(cameraTiles([row("cam-11111111-aaaa", "Host", 0, 0.5), row("cam-22222222-bbbb", "Product", 0.5, 0.5, { hidden: true })])).toEqual([]);
    expect(cameraTiles(null)).toEqual([]);
  });

  it("finds the camera under a tap, the one on top first", () => {
    const tiles = cameraTiles([row("cam-11111111-aaaa", "Host", 0, 1), row("cam-22222222-bbbb", "Product", 0.7, 0.3, { y: 0.7, h: 0.3, z: 5 })]);
    expect(cameraAt(tiles, 0.2, 0.2)?.name).toBe("Host");
    expect(cameraAt(tiles, 0.85, 0.85)?.name).toBe("Product");
  });

  it("maps a tap in the black bars to nothing", () => {
    const area = { w: 400, h: 400 }, picture = { w: 1280, h: 720 };
    expect(pictureBox(area, picture)).toEqual({ x: 0, y: 87.5, w: 400, h: 225 });
    expect(pointInPicture(area, picture, 200, 20)).toBeNull();
    expect(pointInPicture(area, picture, 100, 200)).toEqual({ x: 0.25, y: 0.5 });
  });

  it("enlarges one half of a split picture to fill a phone-shaped area without cutting it", () => {
    const area = { w: 390, h: 360 }, picture = { w: 1280, h: 720 };
    const t = focusTransform(area, picture, { x: 0.5, y: 0, w: 0.5, h: 1 });
    const box = pictureBox(area, picture);
    const shownW = 0.5 * box.w * t.scale, shownH = box.h * t.scale;
    expect(shownW).toBeLessThanOrEqual(390.001);
    expect(shownH).toBeLessThanOrEqual(360.001);
    expect(Math.max(shownW / 390, shownH / 360)).toBeCloseTo(1, 5); // touches the area on one side
    expect(shownW * shownH).toBeGreaterThan(0.5 * box.w * box.h * 2.5); // over two and a half times larger than before
    // centred
    const left = t.x + t.scale * (box.x + 0.5 * box.w);
    expect(left + shownW / 2).toBeCloseTo(195, 5);
  });

  it("reports where each camera is really drawn for every layout", () => {
    const layouts = { a: { x: 0, y: 0, w: 1, h: 1, z: 1 }, b: { x: 0.6, y: 0.6, w: 0.35, h: 0.35, z: 2 } };
    expect(Object.keys(stageRects({ scene: "solo", visibleIds: ["a", "b"], activeId: "b", expandedId: null, layouts }))).toEqual(["b"]);
    expect(stageRects({ scene: "split", visibleIds: ["a", "b"], activeId: null, expandedId: null, layouts })).toEqual({ a: { x: 0, y: 0, w: 0.5, h: 1, z: 1 }, b: { x: 0.5, y: 0, w: 0.5, h: 1, z: 1 } });
    expect(stageRects({ scene: "freeform", visibleIds: ["a", "b"], activeId: null, expandedId: null, layouts }).b).toEqual({ x: 0.6, y: 0.6, w: 0.35, h: 0.35, z: 2 });
    expect(Object.keys(stageRects({ scene: "grid", visibleIds: ["a", "b", "c"], activeId: null, expandedId: "c", layouts }))).toEqual(["c"]);
    const three = stageRects({ scene: "grid", visibleIds: ["a", "b", "c"], activeId: null, expandedId: null, layouts });
    expect(three["a"]?.w).toBeCloseTo(2 / 3);
    expect(Object.keys(stageRects({ scene: "grid", visibleIds: ["a", "b", "c", "d", "e"], activeId: null, expandedId: null, layouts }))).toHaveLength(5);
  });
});

describe("the picture stays centred and inside the viewer's video area", () => {
  const picture = { w: 1280, h: 720 };
  const areas = [{ w: 390, h: 300 }, { w: 390, h: 844 }, { w: 820, h: 520 }, { w: 1280, h: 700 }];
  it("Fit shows the whole picture centred on phone, tablet and computer", () => {
    for (const area of areas) {
      const box = pictureBox(area, picture);
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(area.w + 0.01); expect(box.y + box.h).toBeLessThanOrEqual(area.h + 0.01);
      expect(box.x + box.w / 2).toBeCloseTo(area.w / 2); expect(box.y + box.h / 2).toBeCloseTo(area.h / 2);
    }
  });
  it("zoom never slides the picture out of its box, however far it is dragged", () => {
    for (const area of areas) for (const zoom of [1, 2, 4]) for (const pan of [-9999, 0, 9999]) {
      const t = zoomTransform(area, zoom, pan, pan);
      expect(t.x).toBeLessThanOrEqual(0.01); expect(t.y).toBeLessThanOrEqual(0.01);
      expect(t.x + area.w * t.scale).toBeGreaterThanOrEqual(area.w - 0.01); expect(t.y + area.h * t.scale).toBeGreaterThanOrEqual(area.h - 0.01);
    }
  });
  it("a one-camera show fills an upright phone in Fill: the middle of the picture is all camera", () => {
    // Fill on an upright phone shows the middle strip of the 16:9 picture.
    const area = { w: 390, h: 844 };
    const shown = (area.w / area.h) / (picture.w / picture.h), from = (1 - shown) / 2, to = from + shown;
    const camera = defaultTileLayout(0);
    expect(camera.x).toBeLessThanOrEqual(from); expect(camera.x + camera.w).toBeGreaterThanOrEqual(to);
    // The earlier default (a small window from 5% to 40% of the width) left under a quarter of that strip with a picture.
    const before = { x: 0.05, w: 0.35 };
    expect((Math.min(to, before.x + before.w) - Math.max(from, before.x)) / shown).toBeLessThan(0.25);
  });
});

describe("Fill on a viewer's screen never cuts a seller's camera off", () => {
  const phone = { w: 390, h: 700 }, picture = { w: 1280, h: 720 };
  const visible = (t: { scale: number; x: number; y: number }, box: { x: number; y: number; w: number; h: number }, r: { x: number; y: number; w: number; h: number }) => {
    const left = t.x + t.scale * (box.x + r.x * box.w), right = t.x + t.scale * (box.x + (r.x + r.w) * box.w);
    const top = t.y + t.scale * (box.y + r.y * box.h), bottom = t.y + t.scale * (box.y + (r.y + r.h) * box.h);
    return left >= -0.5 && right <= phone.w + 0.5 && top >= -0.5 && bottom <= phone.h + 0.5;
  };
  it("a camera the seller moved to the right edge is shown whole on an upright phone", async () => {
    const { contentRect, fillTransform, needsCameraSafeFill } = await import("./liveCameraView");
    const rows = [{ source_key: "cam-11111111", x: 0.6, y: 0.1, w: 0.38, h: 0.6 }];
    expect(needsCameraSafeFill(rows)).toBe(true);
    const content = contentRect(rows), t = fillTransform(phone, picture, content);
    expect(t.scale).toBeGreaterThan(1);
    expect(visible(t, pictureBox(phone, picture), content)).toBe(true);
  });
  it("three cameras spread across the picture all stay whole (the complete picture is shown)", async () => {
    const { contentRect, fillTransform, needsCameraSafeFill } = await import("./liveCameraView");
    const rows = [{ source_key: "cam-11111111", x: 0, y: 0, w: 1, h: 1 }, { source_key: "cam-22222222", x: 0.68, y: 0.66, w: 0.3, h: 0.3 }, { source_key: "cam-33333333", x: 0.02, y: 0.66, w: 0.3, h: 0.3 }];
    expect(needsCameraSafeFill(rows)).toBe(true);
    const t = fillTransform(phone, picture, contentRect(rows));
    expect(t.scale).toBe(1);
    for (const r of rows) expect(visible(t, pictureBox(phone, picture), r)).toBe(true);
  });
  it("two cameras side by side in the middle are enlarged but neither is cut", async () => {
    const { contentRect, fillTransform } = await import("./liveCameraView");
    const rows = [{ source_key: "cam-11111111", x: 0.3, y: 0.2, w: 0.2, h: 0.6 }, { source_key: "cam-22222222", x: 0.5, y: 0.2, w: 0.2, h: 0.6 }];
    const t = fillTransform(phone, picture, contentRect(rows));
    expect(t.scale).toBeGreaterThan(1.5);
    for (const r of rows) expect(visible(t, pictureBox(phone, picture), r)).toBe(true);
  });
  it("one camera that fills the whole picture keeps the ordinary Fill the viewer chose", async () => {
    const { needsCameraSafeFill } = await import("./liveCameraView");
    expect(needsCameraSafeFill([{ source_key: "cam-11111111", ...defaultTileLayout(0) }])).toBe(false);
    expect(needsCameraSafeFill([])).toBe(false);
  });
  it("a hidden camera does not count", async () => {
    const { contentRect } = await import("./liveCameraView");
    const c = contentRect([{ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, { x: 0.6, y: 0.6, w: 0.4, h: 0.4, hidden: true }]);
    expect([c.x, c.y]).toEqual([0.1, 0.1]); expect(c.w).toBeCloseTo(0.3); expect(c.h).toBeCloseTo(0.3);
  });
});
