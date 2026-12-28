import { describe, expect, it } from "vitest";
import { groupSettings, searchSettings, SETTINGS_ENTRIES, SETTINGS_GROUPS, visibleSettings } from "./settingsCenter";

const labels = (group: string) => SETTINGS_ENTRIES.filter((e) => e.group === group).map((e) => e.label);

describe("Settings & Privacy Center", () => {
  it("uses the five approved groups in order", () => {
    expect(SETTINGS_GROUPS.map((g) => g.title)).toEqual(["Account", "Experience", "Shopping and Selling", "Safety and Support", "Account and Data Management"]);
  });
  it("lists every approved Account and Safety entry", () => {
    expect(labels("account")).toEqual(["Shipping addresses", "Personal information", "Security & Sign-In", "Account security", "Privacy"]);
    expect(labels("safety")).toEqual(["Blocked accounts", "Muted accounts", "Privacy dashboard", "Buyer & Seller Protection", "Policies and agreements", "Help and Support"]);
    expect(labels("data")).toEqual(["Personal data requests", "Account deactivation", "Account deletion"]);
  });
  it("shows seller settings only to sellers", () => {
    expect(visibleSettings({ isSeller: false }).some((e) => e.key === "seller")).toBe(false);
    expect(visibleSettings({ isSeller: true }).some((e) => e.key === "seller")).toBe(true);
  });
  it("finds entries by their label or by related words, label matches first", () => {
    const all = visibleSettings({ isSeller: true });
    expect(searchSettings(all, "block")[0]?.key).toBe("blocked");
    expect(searchSettings(all, "español").map((e) => e.key)).toEqual(["language"]);
    expect(searchSettings(all, "quiet hours").map((e) => e.key)).toEqual(["notifications"]);
    expect(searchSettings(all, "automatic activity")[0]?.key).toBe("community-activity");
    expect(searchSettings(all, "privacy")[0]?.key).toBe("privacy");
    expect(searchSettings(all, "zzzz")).toEqual([]);
    expect(searchSettings(all, "  ")).toHaveLength(all.length);
  });
  it("keeps settings that are not built yet marked unavailable instead of linking anywhere", () => {
    const pending = SETTINGS_ENTRIES.filter((e) => e.target.kind === "unavailable").map((e) => e.key);
    expect(pending).toEqual([]);
    expect(SETTINGS_ENTRIES.find((e) => e.key === "flex")?.target).toEqual({ kind: "section", section: "flex" });
    expect(SETTINGS_ENTRIES.find((e) => e.key === "deactivate")?.target).toEqual({ kind: "section", section: "deactivate" });
  });
  it("leaves out groups with no match", () => {
    const hit = groupSettings(searchSettings(visibleSettings({ isSeller: false }), "shipping"));
    expect(hit.map((g) => g.key)).toEqual(["account"]);
  });
  it("finds Security & Sign-In by any of the words for what it now holds", () => {
    const all = visibleSettings({ isSeller: false });
    for (const q of ["passkey", "fingerprint", "face id", "remember username", "keep me signed in", "trusted device", "active sessions", "sign out everywhere", "new device alert", "password"]) {
      expect(searchSettings(all, q).map((e) => e.key), q).toContain("security-signin");
    }
  });
});
