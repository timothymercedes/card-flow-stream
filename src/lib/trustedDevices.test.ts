import { describe, expect, it } from "vitest";
import { deviceRef, familyLabel, forgottenSince, groupTrustedDevices, type DeviceSignal } from "./trustedDevices";

const sig = (device_hash: string, created_at: string, ua_hash: string | null = "ua1", country: string | null = "US"): DeviceSignal => ({ device_hash, ua_hash, country, created_at });
const names = (h: string | null) => (h === "ua1" ? "Chrome · Windows" : h === "ua2" ? "Safari · iPhone or iPad" : null);

describe("recognised devices list", () => {
  it("names the kind of browser without a version", () => {
    expect(familyLabel("chrome.android.phone")).toBe("Chrome · Android phone");
    expect(familyLabel("app.ios.phone")).toBe("PullBid Live app · iPhone or iPad");
    expect(familyLabel("other.linux.desktop")).toBe("Linux");
    expect(familyLabel(null)).toBeNull();
  });
  it("shows one row per device with first and last sign-in, this device first", () => {
    const list = groupTrustedDevices([sig("aaaa", "2026-12-20T00:00:00Z"), sig("bbbb", "2026-12-25T00:00:00Z", "ua2"), sig("aaaa", "2026-12-01T00:00:00Z"), sig("aaaa", "2026-12-10T00:00:00Z")], [], "aaaa", names);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ current: true, label: "Chrome · Windows", firstSeen: "2026-12-01T00:00:00Z", lastSeen: "2026-12-20T00:00:00Z" });
    expect(list[1]).toMatchObject({ current: false, label: "Safari · iPhone or iPad" });
  });
  it("never returns the stored device value, only a short reference", () => {
    const hash = "0123456789abcdef0123456789abcdef01234567";
    const [row] = groupTrustedDevices([sig(hash, "2026-12-20T00:00:00Z")], [], null, names);
    expect(row!.id).toBe(deviceRef(hash)); expect(row!.id).toHaveLength(16); expect(JSON.stringify(row)).not.toContain(hash);
  });
  it("leaves out a removed device until it signs in again, and never hides the device in use", () => {
    const signals = [sig("aaaa", "2026-12-20T00:00:00Z"), sig("bbbb", "2026-12-21T00:00:00Z")];
    const forgets = [{ device: "bbbb", at: "2026-12-22T00:00:00Z" }, { device: "aaaa", at: "2026-12-22T00:00:00Z" }];
    expect(groupTrustedDevices(signals, forgets, "aaaa", names).map((d) => d.current)).toEqual([true]);
    expect(groupTrustedDevices([...signals, sig("bbbb", "2026-12-23T00:00:00Z")], forgets, "aaaa", names)).toHaveLength(2);
  });
  it("counts a device as removed only while it has not signed in since", () => {
    expect(forgottenSince("2026-12-20T00:00:00Z", "2026-12-21T00:00:00Z")).toBe(true);
    expect(forgottenSince("2026-12-22T00:00:00Z", "2026-12-21T00:00:00Z")).toBe(false);
    expect(forgottenSince("2026-12-22T00:00:00Z", null)).toBe(false);
  });
});
