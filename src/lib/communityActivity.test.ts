import { describe, expect, it } from "vitest";
import { groupVaultActivity, vaultGroupText, COMMUNITY_ACTIVITY_KINDS, communityActivityAllowed, communityActivitySchemaMissing, DEFAULT_COMMUNITY_ACTIVITY, normalizeCommunityActivity, safeCommunityActivityHref, safeCommunityActivityImage } from "./communityActivity";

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

describe("compact Public Vault announcements", () => {
  const post = (id: string, user: string, kind: string | null, source?: string) => ({ id, user_id: user, image_url: kind ? `https://img/${id}.jpg` : null, activity_kind: kind, activity_source_id: source ?? id });
  it("turns ten items a member made public into one announcement with three pictures and +7", () => {
    const items = Array.from({ length: 10 }, (_, i) => post(`p${i}`, "tim", "vault_item"));
    const grouped = groupVaultActivity([post("m1", "ana", null), ...items, post("a1", "tim", "vault_announcement")]);
    expect(grouped.map((g) => g.type)).toEqual(["post", "vault"]);
    const g = grouped[1]!; if (g.type !== "vault") throw new Error("expected a group");
    expect(g.group.count).toBe(10); expect(g.group.thumbs).toHaveLength(3); expect(g.group.extra).toBe(7); expect(g.group.anchor.id).toBe("p0");
    expect(vaultGroupText("@tim", 10)).toBe("@tim added 10 items to their Public Vault. Check it out!");
  });
  it("counts an item once however many times it was announced, and keeps other members and other posts apart", () => {
    const grouped = groupVaultActivity([post("p1", "tim", "vault_item", "card-1"), post("p2", "tim", "vault_item", "card-1"), post("t1", "tim", "trade"), post("p3", "ana", "vault_item")]);
    expect(grouped.map((g) => g.type)).toEqual(["vault", "post", "vault"]);
    const first = grouped[0]!; if (first.type !== "vault") throw new Error("expected a group");
    expect(first.group.count).toBe(1);
  });
});
