import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emailChangeAlertRecipient } from "./emailChangeAlert";

describe("email change alert recipient", () => {
  it("uses only the address the server recorded for the request", () => {
    expect(emailChangeAlertRecipient("Old@Example.com ", "new@example.com")).toBe("old@example.com");
  });
  it("sends nothing without a server record, or when it equals the current address", () => {
    expect(emailChangeAlertRecipient(undefined, "new@example.com")).toBeNull();
    expect(emailChangeAlertRecipient(null, "new@example.com")).toBeNull();
    expect(emailChangeAlertRecipient("not-an-email", "new@example.com")).toBeNull();
    expect(emailChangeAlertRecipient("new@example.com", "NEW@example.com")).toBeNull();
  });
  it("the handler never addresses the alert to the member-editable profile email", () => {
    const src = readFileSync("src/lib/eventEmail.functions.ts", "utf8");
    const fn = src.slice(src.indexOf("export const syncAccountEmailFn"));
    expect(fn).toContain("emailChangeAlertRecipient(");
    expect(fn).not.toMatch(/to:\s*previous/);
  });
});
