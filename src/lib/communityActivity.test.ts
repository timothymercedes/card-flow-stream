import { describe, expect, it } from "vitest";
import { groupProfileActivity, merchandiseGroupText, groupVaultActivity, vaultGroupText, COMMUNITY_ACTIVITY_KINDS, communityActivityAllowed, communityActivitySchemaMissing, DEFAULT_COMMUNITY_ACTIVITY, normalizeCommunityActivity, safeCommunityActivityHref, safeCommunityActivityImage } from "./communityActivity";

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

describe("compact announcements on a profile", () => {
  const post = (id: string, kind: string | null, href?: string) => ({ id, user_id: "tim", image_url: `https://img/${id}.jpg`, activity_kind: kind, activity_source_id: kind ? id : null, activity_href: href ?? null });
  it("folds shared merchandise into one entry with three pictures, each to its own listing, and a count of the rest", () => {
    const listing = (n: number) => `/market/00000000-0000-4000-8000-00000000000${n}`;
    const grouped = groupProfileActivity([post("photo", null), ...[1, 2, 3, 4, 5].map((n) => post(`m${n}`, "merchandise", listing(n))), post("win", "achievement")]);
    expect(grouped.map((g) => g.type)).toEqual(["post", "merchandise", "post"]);
    const g = grouped[1]!; if (g.type !== "merchandise") throw new Error("expected merchandise");
    expect(g.group.count).toBe(5); expect(g.group.extra).toBe(2); expect(g.group.posts).toHaveLength(5);
    expect(g.group.items.map((i) => i.href)).toEqual([listing(1), listing(2), listing(3)]);
    expect(merchandiseGroupText("@tim", 5)).toBe("@tim shared 5 new items for sale.");
  });
  it("never folds a member's own photo or video posts", () => {
    const grouped = groupProfileActivity([post("a", null), post("b", null), post("c", null)]);
    expect(grouped.map((g) => g.type)).toEqual(["post", "post", "post"]);
  });
  it("gives each small Vault picture the link of its own item", () => {
    const item = "/vault/discover?owner=tim&item=00000000-0000-4000-8000-000000000001";
    const g = groupVaultActivity([post("v1", "vault_item", item)])[0]!; if (g.type !== "vault") throw new Error("expected a group");
    expect(g.group.links).toEqual([item]);
  });

  it("picture updates are one family a member can switch off, and their links open the profile or store", async () => {
    const { isPictureActivity, safeCommunityActivityHref } = await import("./communityActivity");
    expect(communityActivityAllowed({ enabled: true, kinds: { pictures: false } }, "pictures")).toBe(false);
    expect(communityActivityAllowed({}, "pictures")).toBe(true);
    for (const kind of ["profile_picture", "cover_photo", "store_logo", "store_banner"]) expect(isPictureActivity(kind)).toBe(true);
    expect(isPictureActivity("merchandise")).toBe(false);
    expect(safeCommunityActivityHref("/@MeekM")).toBe("/@MeekM");
    expect(safeCommunityActivityHref("/seller/MeekM")).toBe("/seller/MeekM");
    expect(safeCommunityActivityHref("/@MeekM/../admin")).toBeNull();
    expect(safeCommunityActivityHref("//evil.example")).toBeNull();
  });
});
