// Owner rule (Dec 20 2026): a camera is shown whole by default. Fit never stretches or cuts a picture, Fill is the
// host's own choice, and buyers on a phone, a tablet and a computer see the complete layout the host arranged.
import { describe, expect, it } from "vitest";
import { GRID_MAX, pictureBox, presetRects, stageRects } from "@/lib/liveCameraView";
import { boxesOverlap, chatStripHeight, roomDevice, sideWidth, stackedRoom, videoInsets, type ChatMode } from "@/lib/liveRoomLayout";
import { BROADCAST_BLIP_GRACE_MS, STALLED_CAMERA_MS, STALLED_CAMERA_RESTARTS, fitRect, shouldRestartStalledCamera } from "@/lib/studioSources";

const FRAME = { w: 1280, h: 720 };
const CAMERAS = [{ name: "wide 16:9", w: 1280, h: 720 }, { name: "4:3", w: 640, h: 480 }, { name: "upright phone 9:16", w: 720, h: 1280 }];
const ids = (n: number) => Array.from({ length: n }, (_, i) => `cam${i + 1}`);
const px = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x * FRAME.w, y: r.y * FRAME.h, w: r.w * FRAME.w, h: r.h * FRAME.h });
const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

describe("Solo, Split and Grid windows", () => {
  for (const scene of ["solo", "split", "grid"] as const) {
    for (let n = 1; n <= GRID_MAX; n += 1) {
      it(`${scene} with ${n} camera(s): windows stay inside the picture and never overlap`, () => {
        const rects = Object.values(presetRects(scene, ids(n))).map(px);
        expect(rects.length).toBe(scene === "solo" ? 1 : scene === "split" ? Math.min(2, n) : n);
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(-0.01); expect(r.y).toBeGreaterThanOrEqual(-0.01);
          expect(r.x + r.w).toBeLessThanOrEqual(FRAME.w + 0.01); expect(r.y + r.h).toBeLessThanOrEqual(FRAME.h + 0.01);
        }
        rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(boxesOverlap(a, b)).toBe(false)));
      });
    }
  }

  it("Grid shows every camera up to nine; a Flex room of eight leaves nobody out", () => {
    expect(Object.keys(presetRects("grid", ids(8)))).toEqual(ids(8));
    expect(Object.keys(presetRects("grid", ids(12))).length).toBe(GRID_MAX);
  });

  it("the chosen camera leads and buyers are told the same windows the broadcast draws", () => {
    const told = stageRects({ scene: "split", visibleIds: ids(3), activeId: "cam2", expandedId: null, layouts: {} });
    expect(told).toEqual(presetRects("split", ["cam2", "cam1", "cam3"]));
    expect(told["cam2"]).toMatchObject({ x: 0, w: 0.5 });
    expect(told["cam3"]).toBeUndefined();
  });

  for (const scene of ["solo", "split", "grid"] as const) {
    for (const n of [1, 2, 3, 4, 6, 8]) {
      for (const camera of CAMERAS) {
        it(`Fit shows the whole ${camera.name} picture, unstretched, in ${scene} with ${n}`, () => {
          for (const window of Object.values(presetRects(scene, ids(n))).map(px)) {
            const drawn = fitRect(camera.w, camera.h, window.x, window.y, window.w, window.h, "contain")!;
            expect(close(drawn.w / drawn.h, camera.w / camera.h)).toBe(true);
            expect(drawn.x).toBeGreaterThanOrEqual(window.x - 0.01); expect(drawn.y).toBeGreaterThanOrEqual(window.y - 0.01);
            expect(drawn.x + drawn.w).toBeLessThanOrEqual(window.x + window.w + 0.01);
            expect(drawn.y + drawn.h).toBeLessThanOrEqual(window.y + window.h + 0.01);
            // As large as the window allows: it touches the window on at least one pair of sides.
            expect(close(drawn.w, window.w) || close(drawn.h, window.h)).toBe(true);
          }
        });
      }
    }
  }

  it("Fill covers its window and keeps the picture's shape; only then may edges fall outside", () => {
    const drawn = fitRect(1280, 720, 0, 0, 640, 720, "cover")!;
    expect(close(drawn.w / drawn.h, 16 / 9)).toBe(true);
    expect(drawn.w).toBeGreaterThanOrEqual(640); expect(drawn.h).toBeGreaterThanOrEqual(720);
    expect(fitRect(0, 0, 0, 0, 640, 720, "contain")).toBeNull();
  });
});

describe("buyers see the complete layout on every screen", () => {
  const screens = [
    { name: "phone", w: 390, h: 844 }, { name: "small phone", w: 360, h: 640 }, { name: "phone on its side", w: 844, h: 390 },
    { name: "upright tablet", w: 820, h: 1180 }, { name: "tablet on its side", w: 1180, h: 820 }, { name: "computer", w: 1440, h: 900 }, { name: "wide computer", w: 1920, h: 1080 },
  ];
  const modes: ChatMode[] = ["hidden", "compact", "expanded"];
  for (const screen of screens) {
    for (const mode of modes) {
      it(`${screen.name}, chat ${mode}: the whole picture and every camera window fit the video section`, () => {
        const device = roomDevice(screen.w, screen.h);
        const stacked = stackedRoom(device);
        const panelH = stacked ? 190 : 120;
        const strip = chatStripHeight({ mode, device, viewportH: screen.h, panelH });
        const side = sideWidth({ mode, device, viewportW: screen.w });
        const inset = videoInsets({ boxed: true, stacked, side, strip, panelH });
        const area = { w: screen.w - inset.left - inset.right, h: screen.h - inset.top - inset.bottom };
        expect(area.w).toBeGreaterThan(200); expect(area.h).toBeGreaterThan(120);
        const shown = pictureBox(area, FRAME);
        expect(close(shown.w / shown.h, 16 / 9)).toBe(true);
        expect(shown.x).toBeGreaterThanOrEqual(-0.01); expect(shown.y).toBeGreaterThanOrEqual(-0.01);
        expect(shown.x + shown.w).toBeLessThanOrEqual(area.w + 0.01); expect(shown.y + shown.h).toBeLessThanOrEqual(area.h + 0.01);
        for (const scene of ["solo", "split", "grid"] as const) {
          for (const r of Object.values(presetRects(scene, ids(4)))) {
            const onScreen = { x: shown.x + r.x * shown.w, y: shown.y + r.y * shown.h, w: r.w * shown.w, h: r.h * shown.h };
            expect(onScreen.x + onScreen.w).toBeLessThanOrEqual(area.w + 0.01);
            expect(onScreen.y + onScreen.h).toBeLessThanOrEqual(area.h + 0.01);
          }
        }
      });
    }
  }
});

describe("camera interruptions", () => {
  const base = { silentForMs: STALLED_CAMERA_MS, pageVisible: true, cameraPaused: false, restartsSoFar: 0, sinceLastRestartMs: 60_000 };
  it("restarts a connected camera only after ten seconds without a picture", () => {
    expect(shouldRestartStalledCamera({ ...base, silentForMs: STALLED_CAMERA_MS - 1 })).toBe(false);
    expect(shouldRestartStalledCamera(base)).toBe(true);
  });
  it("never while the host paused the camera or the page is in the background", () => {
    expect(shouldRestartStalledCamera({ ...base, cameraPaused: true })).toBe(false);
    expect(shouldRestartStalledCamera({ ...base, pageVisible: false })).toBe(false);
  });
  it("stops after a few tries and waits between them, leaving the host's Reconnect button", () => {
    expect(shouldRestartStalledCamera({ ...base, restartsSoFar: STALLED_CAMERA_RESTARTS })).toBe(false);
    expect(shouldRestartStalledCamera({ ...base, sinceLastRestartMs: 5_000 })).toBe(false);
  });
  it("gives a short connection interruption a few seconds before rebuilding the broadcast", () => {
    expect(BROADCAST_BLIP_GRACE_MS).toBeGreaterThanOrEqual(3_000);
    expect(BROADCAST_BLIP_GRACE_MS).toBeLessThanOrEqual(6_000);
  });
});
