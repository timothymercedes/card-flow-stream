import { describe, expect, it } from "vitest";
import { lockWait, staffCodeFailureText, staffCodeLockMinutes, staffCodeProblem, staffGateScreen, staffPortalEntry, STAFF_CODE_LOCK_LADDER } from "./staffCode";
import { assertStaffCodeUnlocked, callStaffCode, ownerStaffCodeCall, readStaffCodeStatus } from "./staffCode.server";

const db = (data: unknown, error: { code?: string; message?: string } | null = null) => ({ rpc: async () => ({ data, error }) });

describe("personal staff codes", () => {
  it("uses personal code entry for every staff account when installed, without an account-MFA pre-step", () => {
    for (const role of ["owner", "admin", "moderator", "support"]) {
      expect(staffPortalEntry({ installed: true, is_staff: true, role, unlocked: false })).toBe("personal");
    }
  });
  it("keeps legacy authenticator recovery fallback only when codes are not installed and closes on unavailable status", () => {
    expect(staffPortalEntry({ installed: false })).toBe("authenticator");
    expect(staffPortalEntry(null)).toBe("unavailable");
  });
  it("applies the same code rules as the database", () => {
    expect(staffCodeProblem("48291", "48291")).toBe("Use exactly 6 digits.");
    expect(staffCodeProblem("4829137", "4829137")).toBe("Use exactly 6 digits.");
    expect(staffCodeProblem("abc123", "abc123")).toBe("Use exactly 6 digits.");
    expect(staffCodeProblem("111111", "111111")).toBe("Use at least 3 different digits.");
    expect(staffCodeProblem("123456", "123456")).toBe("Choose a code that is harder to guess.");
    expect(staffCodeProblem("482913", "482914")).toBe("The two entries do not match.");
    expect(staffCodeProblem("482913", "482913")).toBeNull();
  });
  it("locks out in escalating temporary steps and never permanently", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 50].map(staffCodeLockMinutes)).toEqual([0, 0, 1, 5, 15, 30, 60, 60, 60]);
    expect(STAFF_CODE_LOCK_LADDER.map((s) => staffCodeLockMinutes(s.tries))).toEqual(STAFF_CODE_LOCK_LADDER.map((s) => s.minutes));
  });
  it("tells the person how long to wait and how many tries remain", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    expect(lockWait("2026-12-07T12:00:45Z", now)).toBe("45 seconds");
    expect(lockWait("2026-12-07T12:15:00Z", now)).toBe("15 minutes");
    expect(staffCodeFailureText({ ok: false, reason: "locked", locked_until: "2026-12-07T12:05:00Z" }, now)).toBe("Too many wrong tries. Try again in 5 minutes.");
    expect(staffCodeFailureText({ ok: false, reason: "wrong", tries_before_lock: 1 })).toBe("That code isn't right. 1 more try before a short pause.");
  });
  it("keeps legacy display fallback but staff operations fail closed on missing schema or errors", async () => {
    expect(await readStaffCodeStatus(db(null, { code: "PGRST202" }))).toEqual({ installed: false });
    await expect(assertStaffCodeUnlocked(db(null, { code: "PGRST202" }))).rejects.toThrow("Enter your staff authorization code");
    expect(await readStaffCodeStatus(db(null, { code: "57014", message: "timeout" }))).toMatchObject({ installed: true, unlocked: false });
    await expect(assertStaffCodeUnlocked(db(null, { code: "57014" }))).rejects.toThrow("Enter your staff authorization code");
    await expect(assertStaffCodeUnlocked(db(false))).rejects.toThrow("Enter your staff authorization code");
    await expect(assertStaffCodeUnlocked(db("true"))).rejects.toThrow();
    await expect(assertStaffCodeUnlocked(db(true))).resolves.toBeUndefined();
  });
  it("passes on results without ever echoing the code or raw database errors", async () => {
    expect(await callStaffCode(db({ ok: true }), "staff_code_verify", { _code: "Tiger!Lamp42" })).toEqual({ ok: true });
    expect(await callStaffCode(db({ ok: false, reason: "wrong", tries_before_lock: 2, locked_until: null }), "staff_code_verify", { _code: "x" })).toEqual({ ok: false, reason: "wrong", tries_before_lock: 2 });
    const failed = await callStaffCode(db(null, { message: 'relation "staff_auth_codes" secret detail Tiger!Lamp42' }), "staff_code_verify", { _code: "Tiger!Lamp42" });
    expect(failed).toEqual({ ok: false, reason: "unavailable" });
    expect(await callStaffCode(db(null, { message: "Staff access required" }), "staff_code_verify", { _code: "x" })).toEqual({ ok: false, reason: "unavailable", message: "Staff access required." });
    expect(await ownerStaffCodeCall(db(null, { message: "Owner access required" }), "staff_code_overview")).toEqual({ installed: true, data: null, error: "Owner access required" });
    expect(await ownerStaffCodeCall(db(null, { message: "internal xyz" }), "staff_code_overview")).toEqual({ installed: true, data: null, error: "This could not be completed." });
  });
});

 it("gives safe normal-sign-in instructions only for the recognized session failure", () => {
  expect(staffCodeFailureText({ ok: false, reason: "unavailable", message: "Sign in again to continue." })).toBe("Sign out, then sign in again with your Team Testing email or username and password. Nothing was unlocked.");
  expect(staffCodeFailureText({ ok: false, reason: "unavailable", message: "Untrusted provider error" })).toBe("The check could not be completed. Nothing was unlocked. Please try again.");
 });

describe("a staff member without a personal code", () => {
  it("keeps the staff role and is shown the code setup screen, never the staff area", () => {
    const admin = { installed: true as const, is_staff: true, role: "admin", has_code: false, unlocked: false };
    expect(staffGateScreen(admin)).toBe("create_code");
    expect(staffPortalEntry(admin)).toBe("personal");
  });
  it("is asked for the code once it exists and enters only when it is unlocked", () => {
    expect(staffGateScreen({ installed: true, is_staff: true, role: "admin", has_code: true, unlocked: false })).toBe("enter_code");
    expect(staffGateScreen({ installed: true, is_staff: true, role: "admin", has_code: true, unlocked: true })).toBe("open");
  });
  it("never opens for a member without a staff role or when the check gave no answer", () => {
    expect(staffGateScreen({ installed: true, is_staff: false })).toBe("not_staff");
    expect(staffGateScreen(null)).toBe("closed");
  });
});
