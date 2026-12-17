import { describe, expect, it } from "vitest";
import { cameraAt, cameraTiles, focusTransform, pictureBox, pointInPicture, publicCameraName, stageRects } from "./liveCameraView";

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
    expect(Object.keys(stageRects({ scene: "grid", visibleIds: ["a", "b", "c", "d", "e"], activeId: null, expandedId: null, layouts }))).toHaveLength(4);
  });
});
