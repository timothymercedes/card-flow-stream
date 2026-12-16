import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pickupStep, REJECTION_REASONS, type PickupSummary } from "./pickupCenter";

const base: PickupSummary = { orderId: "o", title: "Item", role: "buyer", merchandiseCents: 20000, protectionFeeCents: 400, deadlineAt: "2027-01-01T00:00:00Z", maxDeadlineAt: "2027-01-08T00:00:00Z",
  extensionAgreedByMe: false, extensionAgreedByOther: false, holdReason: null, cancelledAt: null, acceptedAt: null, pickedUpAt: null, codeExpiresAt: null, appointment: null, proposal: null, blockers: ["appointment", "buyer_acceptance"], openCase: null };
const appt = { id: "a", startsAt: "2026-12-20T15:00:00Z", status: "confirmed" as const, proposedByMe: false, coordinationExtended: false };

describe("guided pickup step", () => {
  it("asks for an appointment first, then for an answer from the right person", () => {
    expect(pickupStep(base)).toBe("schedule");
    expect(pickupStep({ ...base, proposal: { ...appt, status: "proposed", proposedByMe: true } })).toBe("waiting_answer");
    expect(pickupStep({ ...base, proposal: { ...appt, status: "proposed" } })).toBe("answer");
  });
  it("never reaches the handover while ID, live check, either arrival or the buyer's acceptance is missing", () => {
    for (const b of ["identity", "liveness", "buyer_arrival", "seller_arrival", "buyer_acceptance"]) {
      expect(pickupStep({ ...base, appointment: appt, blockers: [b] })).not.toBe("handover");
    }
    expect(pickupStep({ ...base, appointment: appt, blockers: [], acceptedAt: "2026-12-20T15:05:00Z", codeExpiresAt: "2020-01-01T00:00:00Z" })).toBe("inspect");
    expect(pickupStep({ ...base, appointment: appt, blockers: [], acceptedAt: new Date().toISOString(), codeExpiresAt: new Date(Date.now() + 600000).toISOString() })).toBe("handover");
  });
  it("shows a held or disputed pickup as paused and a finished one as complete", () => {
    expect(pickupStep({ ...base, appointment: appt, holdReason: "rejection" })).toBe("paused");
    expect(pickupStep({ ...base, appointment: appt, blockers: ["dispute_open"] })).toBe("paused");
    expect(pickupStep({ ...base, pickedUpAt: "2026-12-20T15:10:00Z" })).toBe("complete");
  });
});

describe("the app only calls steps the rehearsed package defines, with the names it defines", () => {
  const schema = readFileSync("release-candidates/local-pickup-protection/schema.sql", "utf8") + readFileSync("drizzle/migrations/0191_local_pickup_handoff_codes.sql", "utf8") + readFileSync("drizzle/migrations/0232_team_testing_consolidation.sql", "utf8") + readFileSync("drizzle/migrations/0234_pickup_seller_address_control.sql", "utf8");
  const params = new Map<string, string[]>();
  for (const m of schema.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(([^)]*)\)/g)) params.set(m[1]!, m[2]!.split(",").map((p) => p.trim().split(/\s+/)[0]!).filter(Boolean));
  const tables = new Set([...schema.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?public\.(\w+)/g)].map((m) => m[1]!).concat(["user_roles", "profiles"]));
  const code = readFileSync("src/lib/pickupCenter.server.ts", "utf8");
  it("every database step and argument exists", () => {
    const calls = [...code.matchAll(/(?:rpc|act)\((?:db, )?"(\w+)"(?:, \{([^}]*)\})?/g)];
    expect(calls.length).toBeGreaterThan(15);
    for (const c of calls) {
      expect(params.has(c[1]!), c[1]).toBe(true);
      for (const k of (c[2] ?? "").split(",").map((p) => p.trim().split(":")[0]!.trim()).filter(Boolean)) expect(params.get(c[1]!), `${c[1]}.${k}`).toContain(k);
    }
  });
  it("every table it reads exists in the package", () => {
    for (const m of code.matchAll(/\.from\("(\w+)"\)/g)) expect(tables.has(m[1]!), m[1]).toBe(true);
  });
  it("offers exactly the eleven rejection reasons the database accepts", () => {
    const list = schema.match(/_reason NOT IN \(([^)]*)\)/)![1]!.match(/'(\w+)'/g)!.map((s) => s.slice(1, -1));
    expect(REJECTION_REASONS.map((r) => r.value)).toEqual(list);
    expect(list).toHaveLength(11);
  });
});

import { SAFETY_ANSWERS, safetyAnswerMessage } from "./pickupCenter";
describe("safety check-in answers", () => {
  it("offers exactly the Owner's six answers, in order", () => {
    expect(SAFETY_ANSWERS.map((a) => a.label)).toEqual(["Everything Is Okay", "Ready to Complete Transaction", "Can't Find Each Other", "Need More Time", "Problem With Merchandise", "I Feel Unsafe / Need Assistance"]);
  });
  it("tells an unsafe member to get safe and call 911, without promising monitoring or a response", () => {
    const m = safetyAnswerMessage("unsafe", "buyer", null);
    expect(m).toMatch(/call 911/); expect(m).toMatch(/paused/);
    expect(m).not.toMatch(/monitor|on (the|our) way|will respond|escrow/i);
  });
  it("says honestly when the one 15-minute extension was already used", () => {
    expect(safetyAnswerMessage("cant_find", "seller", true)).toMatch(/15 more minutes added, once/);
    expect(safetyAnswerMessage("cant_find", "seller", false)).toMatch(/already used/);
  });
});
