import { describe, expect, it } from "vitest";
import { COMMUNITY_ACTIVITY_KINDS, communityActivityAllowed, communityActivitySchemaMissing, DEFAULT_COMMUNITY_ACTIVITY, normalizeCommunityActivity, safeCommunityActivityHref, safeCommunityActivityImage } from "./communityActivity";

const item = "11111111-1111-4111-8111-111111111111";

describe("automatic Community activity rules", () => {
  it("shares every eligible public family by default", () => {
    for (const kind of COMMUNITY_ACTIVITY_KINDS) expect(communityActivityAllowed(null, kind)).toBe(true);
  });
  it("keeps independent switches and a master opt-out", () => {
    const off = normalizeCommunityActivity({ enabled: true, kinds: { vault: false } });
    expect(off.kinds.vault).toBe(false);
    expect(off.kinds.show).toBe(true);
    expect(communityActivityAllowed({ enabled: false }, "show")).toBe(false);
    expect(communityActivityAllowed({ enabled: true, kinds: { show: false } }, "show")).toBe(false);
  });
  it("normalizes malformed or partial account data without changing the approved defaults", () => {
    expect(normalizeCommunityActivity("bad")).toEqual(DEFAULT_COMMUNITY_ACTIVITY);
    expect(normalizeCommunityActivity({ kinds: null }).kinds.trade).toBe(true);
  });
  it("accepts only the server-generated local activity destinations", () => {
    expect(safeCommunityActivityHref(`/vault/discover?owner=collector&item=${item}`)).toContain("collector");
    expect(safeCommunityActivityHref(`/shows/${item}`)).toContain(item);
    expect(safeCommunityActivityHref("https://example.com/steal")).toBeNull();
    expect(safeCommunityActivityHref("/profile?private=true")).toBeNull();
  });
  it("uses https previews only and distinguishes missing columns from a network failure", () => {
    expect(safeCommunityActivityImage("https://images.example/item.jpg")).toContain("https://");
    expect(safeCommunityActivityImage("javascript:alert(1)")).toBeNull();
    expect(communityActivitySchemaMissing({ code: "42703", message: "column posts.activity_kind does not exist" })).toBe(true);
    expect(communityActivitySchemaMissing({ code: "08006", message: "connection failure" })).toBe(false);
  });
});
