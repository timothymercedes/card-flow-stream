import { describe, expect, it } from "vitest";
import { EVENT_EMAILS, eventEmailAllowed, eventEmailKey, type EventEmailKind } from "@/lib/eventEmails";
import { TEMPLATES } from "@/lib/email-templates/registry";
import { emailChangeProblem } from "@/lib/emailChange";

const kinds = Object.keys(EVENT_EMAILS) as EventEmailKind[];

describe("event emails (Owner request Dec 15 2026)", () => {
  it("covers the eight approved categories, each with its own registered template", () => {
    expect(kinds.sort()).toEqual(["delivered", "pickup", "refund_dispute", "rewards", "security_alert", "seller_approved", "support_ticket", "tracking_update"]);
    for (const k of kinds) expect(TEMPLATES[EVENT_EMAILS[k].template]).toBeDefined();
    expect(new Set(kinds.map((k) => EVENT_EMAILS[k].template)).size).toBe(8);
  });
  it("sends only when the member turned email alerts on and left that category on", () => {
    expect(eventEmailAllowed("tracking_update", null)).toBe(false);
    expect(eventEmailAllowed("tracking_update", { email_enabled: false, cat_orders: true })).toBe(false);
    expect(eventEmailAllowed("tracking_update", { email_enabled: true, cat_orders: false })).toBe(false);
    expect(eventEmailAllowed("tracking_update", { email_enabled: true, cat_orders: true })).toBe(true);
    expect(eventEmailAllowed("seller_approved", { email_enabled: true, cat_seller: false })).toBe(false);
    expect(eventEmailAllowed("rewards", { email_enabled: true, cat_system: false })).toBe(false);
  });
  it("always sends account safety notices", () => {
    expect(eventEmailAllowed("security_alert", null)).toBe(true);
    expect(eventEmailAllowed("security_alert", { email_enabled: false, cat_system: false })).toBe(true);
  });
  it("gives a repeated event the same key and different members or events different keys", () => {
    expect(eventEmailKey("delivered", "o1-DELIVERED-2026", "u1")).toBe(eventEmailKey("delivered", "o1-DELIVERED-2026", "u1"));
    expect(eventEmailKey("delivered", "o1", "u1")).not.toBe(eventEmailKey("delivered", "o1", "u2"));
    expect(eventEmailKey("delivered", "o1", "u1")).not.toBe(eventEmailKey("tracking_update", "o1", "u1"));
    expect(eventEmailKey("pickup", "a b/c:d", "u1")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("never advertises disabled features or names another brand", () => {
    for (const k of kinds) expect(JSON.stringify(EVENT_EMAILS[k])).not.toMatch(/lovable|PB Trade|PB Store/i);
  });
});

describe("changing the sign-in email", () => {
  it("needs a valid, different address and the current password", () => {
    expect(emailChangeProblem("a@b.com", "not-an-email", "pw")).toBe("Enter a valid email address.");
    expect(emailChangeProblem("a@b.com", " A@B.com ", "pw")).toBe("That is already your email.");
    expect(emailChangeProblem("a@b.com", "new@b.com", "")).toBe("Enter your current password to confirm it's you.");
    expect(emailChangeProblem("a@b.com", "new@b.com", "pw")).toBeNull();
  });
});
