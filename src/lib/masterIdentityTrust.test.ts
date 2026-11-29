import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { planSharedIdentityPatch } from "./masterIdentity.server";

const input = { category: "pokemon", name: "Pikachu", image_url: "https://evil.test/x.png", rarity: "Fake", confidence_score: 1, external_ids: { tcgplayer: "999" }, provider_keys: ["invented-1"] };

describe("shared card identity patching", () => {
  it("a member cannot change descriptive fields, external ids or confidence on a shared row", () => {
    const patch = planSharedIdentityPatch({ image_url: null, rarity: null, confidence_score: null, external_ids: {}, provider_keys: [] }, input, [], false);
    expect(patch).toEqual({});
  });
  it("a member may attach only server-verified keys", () => {
    const patch = planSharedIdentityPatch({ provider_keys: ["base1-13"] }, input, ["sv4-58"], false);
    expect(patch).toEqual({ provider_keys: ["base1-13", "sv4-58"] });
  });
  it("trusted service flows keep filling missing fields", () => {
    const patch = planSharedIdentityPatch({ image_url: null, rarity: null, confidence_score: null, external_ids: {}, provider_keys: [] }, input, ["k"], true);
    expect(patch["rarity"]).toBe("Fake");
    expect(patch["provider_keys"]).toEqual(["k"]);
  });
});
