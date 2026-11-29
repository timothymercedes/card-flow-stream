import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { trustedCheckoutOrigin, bazaarCheckoutReturnUrl, validatePaymentReturnUrl } from "./checkoutReturnOrigin";
import { readCollectionAvailability } from "./collectionAvailability";

describe("trusted checkout destinations", () => {
  it("uses the configured app or canonical default, never request authority", () => {
    expect(trustedCheckoutOrigin(undefined)).toBe("https://pullbidlive.com");
    expect(trustedCheckoutOrigin("https://www.pullbidlive.com")).toBe("https://www.pullbidlive.com");
  });
  it.each(["https://attacker.invalid", "https://pullbidlive.com.attacker.invalid", "https://attacker@pullbidlive.com", "http://pullbidlive.com", "https://pullbidlive.com:444", "https://pullbidlive.com/path", "https://pullbidlive.com?next=evil", "https://pullbidlive.com#evil"])("denies unsafe configured origin %s", (origin) => {
    expect(() => trustedCheckoutOrigin(origin)).toThrow("Checkout destination is unavailable.");
  });
  it("generates only the Bazaar order confirmation and validates the database order ID", () => {
    expect(bazaarCheckoutReturnUrl("https://pullbidlive.com", "11111111-1111-4111-8111-111111111111")).toBe("https://pullbidlive.com/bazaar/orders/11111111-1111-4111-8111-111111111111?session_id={CHECKOUT_SESSION_ID}");
    expect(() => bazaarCheckoutReturnUrl("https://pullbidlive.com", "../evil")).toThrow();
    expect(() => bazaarCheckoutReturnUrl("https://attacker.invalid", "11111111-1111-4111-8111-111111111111")).toThrow();
  });
  it("preserves approved sandbox preview confirmation without trusting Host", () => {
    const raw = "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}";
    expect(validatePaymentReturnUrl(raw, undefined)).toBe(raw);
    expect(validatePaymentReturnUrl("https://www.pullbidlive.com/checkout/return?test=false", undefined)).toBe("https://pullbidlive.com/checkout/return?test=false");
  });
  it.each([
    "https://attacker.invalid/checkout/return", "https://user@pullbidlive.com/checkout/return", "https://pullbidlive.com:444/checkout/return",
    "https://pullbidlive.com/not-checkout", "https://pullbidlive.com/checkout/return?next=https://attacker.invalid", "https://pullbidlive.com/checkout/return?test=true&test=false",
    "http://localhost:8080/checkout/return?test=false", "http://localhost:9999/checkout/return?test=true", "https://pullbidlive.com/checkout/return#bad",
  ])("rejects manipulated return URL %s", (url) => expect(() => validatePaymentReturnUrl(url, undefined)).toThrow("Invalid payment return address."));
  it("retains legitimate bank onboarding destinations but not arbitrary redirect arguments", () => {
    expect(validatePaymentReturnUrl("https://pullbidlive.com/payouts?from=stripe", undefined, false)).toBe("https://pullbidlive.com/payouts?from=stripe");
    expect(() => validatePaymentReturnUrl("https://pullbidlive.com/payouts?redirect=https://attacker.invalid", undefined, false)).toThrow();
  });
});

// Fixture RLS deliberately excludes hidden rows BEFORE the application query.
function fixtureReadClient(viewer: string | null, failure = false) {
  const rows = [
    { seller_id: "other", visibility: "public", auction_status: "active", expires_at: "2099", tcg_set: "set", tcg_number: "2", is_auction: false, is_demo: false },
    { seller_id: "other", visibility: "private", auction_status: "draft", expires_at: "2099", tcg_set: "set", tcg_number: "2", is_auction: false, is_demo: false },
    { seller_id: "member", visibility: "private", auction_status: "draft", expires_at: "2099", tcg_set: "set", tcg_number: "3", is_auction: false, is_demo: false },
    { seller_id: "other", visibility: "public", auction_status: "cancelled", expires_at: "2099", tcg_set: "set", tcg_number: "4", is_auction: true, is_demo: false },
  ];
  return { from: (table: string) => {
    let visible = table === "listings" ? rows.filter((r) => r.seller_id === viewer || (r.visibility === "public" && !["draft", "private", "cancelled"].includes(r.auction_status))) : [];
    const q: any = {
      select: () => q, eq: (key: keyof typeof rows[number], value: unknown) => { visible = visible.filter((r) => r[key] === value); return q; },
      gt: (key: keyof typeof rows[number], value: string) => { visible = visible.filter((r) => String(r[key]) > value); return q; },
      neq: () => q, or: () => q, limit: () => q,
      then: (resolve: any) => Promise.resolve({ data: visible, error: failure ? {} : null }).then(resolve),
    };
    return q;
  } };
}
describe("caller-scoped collection availability", () => {
  it.each([null, "unrelated"])("counts only visible public listings for %s", async (viewer) => {
    const result = await readCollectionAvailability(fixtureReadClient(viewer), "set", viewer ?? "", "2026");
    expect(result.listings.length).toBe(1);
    expect(result.listings.map((r) => r.tcg_number)).toEqual(["2"]);
  });
  it("retains an owner's authorized hidden rows, without other owners' drafts", async () => {
    const result = await readCollectionAvailability(fixtureReadClient("member"), "set", "member", "2026");
    expect(result.listings.length).toBe(2);
  });
  it("does not misrepresent a failed RLS read as zero availability", async () => {
    await expect(readCollectionAvailability(fixtureReadClient("member", true), "set", "member", "2026")).rejects.toThrow("Availability is unavailable.");
  });
});

describe("unapplied second migration contracts, no SQL execution", () => {
  const sql = readFileSync("release-candidates/security-second/0074_second_security_remediation.sql", "utf8");
  it("requires prior private storage enforcement and known ownership", () => {
    expect(sql).toContain("Apply approved security-eight prerequisite first");
    expect(sql).toContain("Prior private media proxy enforcement must be present");
    expect(sql).toContain("Historical collaboration ownership needs review");
  });
  it("checks disabled/suspended roles and preserves raw target owner hierarchy", () => {
    expect(sql).toContain("u.deleted_at IS NULL");
    expect(sql).toContain("NOT public.is_user_suspended(_user_id)");
    for (const name of ["admin_assign_role", "admin_remove_role"]) {
      const body = sql.split(`CREATE OR REPLACE FUNCTION public.${name}`)[1]?.split("$$;")[0] ?? "";
      expect(body).toContain("IF NOT public.security_actor_active()");
      expect(body).toContain("user_id=_target_user AND role='owner'");
      expect(body).toContain("user_id=_target_user AND role='admin'");
    }
  });
  it("guards both direct read grants and SQL wildcard/public policies for liked activity", () => {
    expect(sql).toContain("REVOKE SELECT ON public.community_post_likes FROM PUBLIC,anon");
    expect(sql).toContain("REVOKE SELECT (%s)");
    expect(sql).toContain("AS RESTRICTIVE FOR ALL TO authenticated\nUSING (public.security_actor_active() AND auth.uid()=user_id)");
  });
  it("corroborates collaboration moderator rows using current accepted membership", () => {
    const body = sql.split("CREATE OR REPLACE FUNCTION public.is_stream_staff")[1]?.split("$$;")[0] ?? "";
    expect(body).toContain("_user=auth.uid()");
    expect(body).toContain("i.status='accepted'");
    expect(body).toContain("j.status='accepted'");
    expect(body).toContain("public.stream_collab_participants");
    expect(body).toContain("m.host_id=s.seller_id");
  });
  it("reruns do not promote historical ambiguity to manual authority or erase messages", () => {
    expect(sql).toContain("SET grant_source='legacy_unverified' WHERE grant_source IS NULL");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS grant_source");
    expect(sql).toContain("Unknown moderator grant provenance");
    expect(/DELETE FROM public\.(?:stream_moderators|stream_mod_messages|stream_collab_invites)/.test(sql)).toBe(false);
  });
  it("prevents invitation retargeting and tags every automatic promotion", () => {
    expect(sql).toContain("Collaboration identity is immutable");
    expect(sql).toContain("Collaboration must start pending");
    for (const name of ["collab_invite_apply_accept", "collab_join_request_apply_accept", "collab_invite_promote_to_mod"]) {
      const body = sql.split(`CREATE OR REPLACE FUNCTION public.${name}()`)[1]?.split("$$;")[0] ?? "";
      expect(body).toContain("grant_source"); expect(body).toContain("'collaboration'");
    }
  });
  it("blocks removed participants self-rejoining or recycling an old accepted invitation", () => {
    expect(sql).toContain('CREATE POLICY "Participant inserts require active host"');
    expect(sql).toContain("Only the host can renew a collaboration invitation");
    expect(sql).toContain("OLD.status<>'pending' OR NEW.status NOT IN ('accepted','declined')");
  });
});