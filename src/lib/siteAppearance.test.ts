import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, appearanceVars, normalizeAppearance } from "./siteAppearance";

const STATUS = ["--live", "--money-in", "--destructive", "--warning", "--highlight"];

describe("site appearance", () => {
  it("keeps the official black and gold look untouched by default", () => {
    expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(appearanceVars(DEFAULT_APPEARANCE, true)).toEqual({ dark: true, glow: "medium", gradient: false, vars: {} });
  });
  it("applies a chosen accent and background without touching status colours", () => {
    const applied = appearanceVars({ ...DEFAULT_APPEARANCE, accent: "blue", background: "midnight-blue", glow: "strong" }, true);
    expect(applied.vars["--primary"]).toBe("oklch(0.72 0.15 250)");
    expect(applied.vars["--background"]).toBe("oklch(0.17 0.035 260)");
    expect(applied.vars["--glow"]).toBe("1.7");
    for (const name of STATUS) expect(applied.vars[name]).toBeUndefined();
  });
  it("switches glow off", () => {
    const applied = appearanceVars({ ...DEFAULT_APPEARANCE, glow: "off" }, true);
    expect(applied.vars["--glow"]).toBe("0");
    expect(applied.vars["--shadow-primary"]).toBe("none");
  });
  it("uses a light surface in light mode even when a dark background was chosen", () => {
    const applied = appearanceVars({ ...DEFAULT_APPEARANCE, mode: "light", background: "burgundy" }, true);
    expect(applied.dark).toBe(false);
    expect(applied.vars["--background"]).toBe("oklch(0.985 0 0)");
    expect(appearanceVars({ ...DEFAULT_APPEARANCE, mode: "light", background: "cream" }, true).vars["--background"]).toBe("oklch(0.96 0.02 90)");
  });
  it("follows the device in auto mode", () => {
    expect(appearanceVars({ ...DEFAULT_APPEARANCE, mode: "auto" }, true).dark).toBe(true);
    expect(appearanceVars({ ...DEFAULT_APPEARANCE, mode: "auto" }, false).dark).toBe(false);
  });
  it("accepts a custom HEX and rejects anything that is not one", () => {
    expect(normalizeAppearance({ accent: "custom", accentHex: "#12ABef" }).accentHex).toBe("#12abef");
    expect(normalizeAppearance({ accent: "custom", accentHex: "red; x" })).toMatchObject({ accent: "gold", accentHex: null });
    expect(normalizeAppearance({ background: "custom", backgroundHex: "url(x)" }).background).toBe("midnight");
    expect(normalizeAppearance({ mode: "neon", glow: "max", accent: "teal" })).toEqual(DEFAULT_APPEARANCE);
    expect(appearanceVars({ ...DEFAULT_APPEARANCE, background: "custom", backgroundHex: "#101828" }, true).vars["--background"]).toBe("#101828");
  });
  it("marks a gradient background", () => {
    const applied = appearanceVars({ ...DEFAULT_APPEARANCE, background: "gradient-aurora" }, true);
    expect(applied.gradient).toBe(true);
    expect(applied.vars["--app-gradient"]).toContain("linear-gradient");
  });
});
