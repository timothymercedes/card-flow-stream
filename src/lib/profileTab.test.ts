import { describe, expect, it } from "vitest";
import { profileTabActive, profileTabTarget } from "./profileTab";

describe("phone Profile tab", () => {
  it("opens the signed-in member's own profile from their account, never a fixed name", () => {
    expect(profileTabTarget(true, "alice")).toEqual({ kind: "profile", username: "alice" });
    expect(profileTabTarget(true, "bob")).toEqual({ kind: "profile", username: "bob" });
  });
  it("sends a member without a profile name to their account page and a visitor to sign-in", () => {
    expect(profileTabTarget(true, null)).toEqual({ kind: "setup" });
    expect(profileTabTarget(true, "  ")).toEqual({ kind: "setup" });
    expect(profileTabTarget(false, "alice")).toEqual({ kind: "signin" });
  });
  it("is highlighted on the member's own profile only", () => {
    expect(profileTabActive("/@alice", true, "alice")).toBe(true);
    expect(profileTabActive("/@Alice/", true, "alice")).toBe(true);
    expect(profileTabActive("/%40alice", true, "alice")).toBe(true);
    expect(profileTabActive("/@bob", true, "alice")).toBe(false);
    expect(profileTabActive("/@alice2", true, "alice")).toBe(false);
    expect(profileTabActive("/feed", true, "alice")).toBe(false);
    expect(profileTabActive("/profile", true, "alice")).toBe(true);
    expect(profileTabActive("/@alice", false, "alice")).toBe(false);
  });
});
