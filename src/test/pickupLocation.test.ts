import { describe, expect, it, vi } from "vitest";
import { locationProvesArrival, samplePickupPosition } from "@/lib/pickupLocation";
describe("Pickup arrival proof", () => {
  it("allows the actual reported 70m uncertainty only when entirely inside 300ft", () => {
    expect(locationProvesArrival(18.56334, 70)).toBe(true);
    expect(locationProvesArrival(3.98877, 70)).toBe(true);
  });
  it("never counts uncertainty overlapping the area as arrival", () => {
    expect(locationProvesArrival(280, 70)).toBe(false);
    expect(locationProvesArrival(301, 1)).toBe(false);
    expect(locationProvesArrival(20, 100)).toBe(false);
  });
  it("rejects invalid fixes and never widens the 300ft boundary", () => {
    expect(locationProvesArrival(400, 0, 500)).toBe(false);
    expect(locationProvesArrival(1, -1)).toBe(false);
    expect(locationProvesArrival(1, Number.NaN)).toBe(false);
    expect(locationProvesArrival(Number.POSITIVE_INFINITY, 1)).toBe(false);
  });
  it("samples progressively and clears its watch after a precise fix", async () => {
    let success: PositionCallback | undefined;
    const clearWatch = vi.fn();
    const geo = { watchPosition: (cb: PositionCallback) => { success=cb; return 7; }, clearWatch } as unknown as Geolocation;
    const samples: number[]=[];
    const result=samplePickupPosition(r => samples.push(r.accuracyM),geo);
    const fix=(accuracy: number) => ({ coords: { latitude: 1, longitude: 2, accuracy }, timestamp: Date.now() }) as GeolocationPosition;
    success!(fix(70)); success!(fix(10));
    expect((await result).accuracyM).toBe(10);
    expect(samples).toEqual([70,10]); expect(clearWatch).toHaveBeenCalledWith(7);
  });
  it("permission denial rejects rather than recording an arrival", async () => {
    let fail: PositionErrorCallback | null | undefined;
    const geo={ watchPosition: (_cb:PositionCallback, error?:PositionErrorCallback|null) => { fail=error; return 1; },clearWatch: vi.fn() } as unknown as Geolocation;
    const result=samplePickupPosition(() => {},geo);
    fail!({code:1} as GeolocationPositionError);
    await expect(result).rejects.toThrow("Location permission is denied");
  });
});
