import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { callerMayProvision, hostMayProvision } from "./eligibility.ts";

const id = "11111111-1111-4111-8111-111111111111";
const answer = (rows: unknown, ok = true) => () => Promise.resolve({ ok, json: () => Promise.resolve(rows) });

Deno.test("an unverified member cannot be given a broadcast input", async () => {
  assertEquals(hostMayProvision({ live_verified: false, verification_status: "none", seller_status: "none" }), false);
  assertEquals(hostMayProvision({ live_verified: false, verification_status: "pending", seller_status: "pending" }), false);
  assertEquals(await callerMayProvision(id, answer([{ live_verified: false, verification_status: "pending", seller_status: null }])), false);
});

Deno.test("verified members and approved sellers keep hosting", async () => {
  assertEquals(hostMayProvision({ live_verified: true }), true);
  assertEquals(hostMayProvision({ verification_status: "approved" }), true);
  assertEquals(hostMayProvision({ seller_status: "approved" }), true);
  assertEquals(await callerMayProvision(id, answer([{ live_verified: true }])), true);
});

Deno.test("a missing profile, failed read or malformed id refuses", async () => {
  assertEquals(hostMayProvision(null), false);
  assertEquals(await callerMayProvision(id, answer([])), false);
  assertEquals(await callerMayProvision(id, answer([{ live_verified: true }], false)), false);
  assertEquals(await callerMayProvision(id, () => Promise.reject(new Error("down"))), false);
  assertEquals(await callerMayProvision("x&select=*", answer([{ live_verified: true }])), false);
});
