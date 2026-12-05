import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import { verifyShippoWebhook } from "./shippoWebhookAuth.server";

const secret = "test-secret";
const body = JSON.stringify({ event: "track_updated", data: { tracking_number: "SHIPPO_DELIVERED" } });
const base = { rawBody: body, authSignature: null, legacySignature: null, urlToken: null, secret, token: undefined };
const v1 = (t: string, b = body, k = secret) => createHmac("sha256", k).update(`${t}.${b}`).digest("hex");

describe("who may post carrier updates", () => {
  it("accepts Shippo's documented signature header", () => {
    expect(verifyShippoWebhook({ ...base, authSignature: `t=1688493073,v1=${v1("1688493073")}` })).toBe(true);
  });
  it("rejects a signature over a different body or key", () => {
    expect(verifyShippoWebhook({ ...base, authSignature: `t=1688493073,v1=${v1("1688493073", "{}")}` })).toBe(false);
    expect(verifyShippoWebhook({ ...base, authSignature: `t=1688493073,v1=${v1("1688493073", body, "wrong")}` })).toBe(false);
  });
  it("rejects a signature whose timestamp was swapped", () => {
    expect(verifyShippoWebhook({ ...base, authSignature: `t=1688493074,v1=${v1("1688493073")}` })).toBe(false);
  });
  it("still accepts the older raw-body signature", () => {
    const legacy = createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyShippoWebhook({ ...base, legacySignature: legacy })).toBe(true);
  });
  it("accepts the self-serve URL token only when it matches", () => {
    expect(verifyShippoWebhook({ ...base, secret: undefined, token: "tok-123", urlToken: "tok-123" })).toBe(true);
    expect(verifyShippoWebhook({ ...base, secret: undefined, token: "tok-123", urlToken: "tok-124" })).toBe(false);
  });
  it("fails closed with nothing configured or nothing sent", () => {
    expect(verifyShippoWebhook({ ...base, secret: undefined, authSignature: `t=1,v1=${v1("1")}` })).toBe(false);
    expect(verifyShippoWebhook(base)).toBe(false);
    expect(verifyShippoWebhook({ ...base, secret: undefined, token: undefined, urlToken: "anything" })).toBe(false);
  });
});
