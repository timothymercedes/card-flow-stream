import { describe, expect, it } from "vitest";
import { clampPhotoView } from "@/lib/photoZoom";

describe("enlarged photo zoom", () => {
  it("never zooms below the whole picture or beyond five times", () => {
    expect(clampPhotoView({ scale: 0.2, x: 0, y: 0 }, 400, 800).scale).toBe(1);
    expect(clampPhotoView({ scale: 9, x: 0, y: 0 }, 400, 800).scale).toBe(5);
  });
  it("cannot be dragged at normal size and stays inside the frame when zoomed", () => {
    expect(clampPhotoView({ scale: 1, x: 120, y: -90 }, 400, 800)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(clampPhotoView({ scale: 2, x: 999, y: -999 }, 400, 800)).toEqual({ scale: 2, x: 200, y: -400 });
    expect(clampPhotoView({ scale: 2, x: 50, y: -60 }, 400, 800)).toEqual({ scale: 2, x: 50, y: -60 });
  });
});
