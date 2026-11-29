import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { auditRange, orderAuditFilter } from "./orderAuditSecurity";
import { bazaarMediaAllowed, claimMediaAllowed, currentStaff, storyMediaAllowed, storageObjectPath, mediaReference, type MediaActor } from "./securityMediaPolicy";
import { recordBetaRequest } from "./betaRequestSecurity";

const actor = (id = "unrelated", roles: string[] = [], active = true): MediaActor => ({ id, roles, active });
const claim = { claimant_user_id: "claimant", buyer_id: "buyer", seller_id: "seller" };
const store = { status: "active", owner_id: "store-owner" };
const now = Date.parse("2026-11-29T15:47:00Z");
const story = { user_id: "story-owner", deleted_at: null, retain_until: null, expires_at: new Date(now + 1000).toISOString(), moderation_status: "approved" };

describe("fresh media authorization matrix", () => {
  it.each(["owner", "admin", "moderator"])("current %s can review retained stories", (role) => {
    expect(storyMediaAllowed(actor("staff", [role]), { ...story, deleted_at: new Date(now).toISOString(), retain_until: new Date(now + 1000).toISOString() }, false, false, true, now)).toBe(true);
  });
  it.each([null, actor(), actor("former"), actor("suspended", ["admin"], false), actor("disabled", ["owner"], false)])("denies unauthorized retained-content review", (viewer) => {
    expect(storyMediaAllowed(viewer, story, true, true, true, now)).toBe(false);
  });
  it("denies expired retained media even to the current owner/staff", () => {
    expect(storyMediaAllowed(actor("staff", ["owner"]), { ...story, deleted_at: new Date(now).toISOString(), retain_until: new Date(now).toISOString() }, true, true, true, now)).toBe(false);
    expect(storyMediaAllowed(actor("story-owner"), { ...story, deleted_at: new Date(now).toISOString() }, true, true, false, now)).toBe(false);
  });
  it("preserves private owner archive and privacy-checked highlights, not expired public stories", () => {
    const expired = { ...story, expires_at: new Date(now).toISOString() };
    expect(storyMediaAllowed(actor("story-owner"), expired, false, false, false, now)).toBe(true);
    expect(storyMediaAllowed(null, expired, true, false, false, now)).toBe(false);
    expect(storyMediaAllowed(null, expired, true, true, false, now)).toBe(true);
    expect(storyMediaAllowed(actor(), expired, false, true, false, now)).toBe(false);
  });
  it.each(["claimant", "buyer", "seller"])("preserves claim file access for %s", (id) => expect(claimMediaAllowed(actor(id), claim)).toBe(true));
  it.each(["owner", "admin"])("preserves current %s claim review", (role) => expect(claimMediaAllowed(actor("staff", [role]), claim)).toBe(true));
  it.each([null, actor(), actor("former"), actor("staff", ["moderator"]), actor("staff", ["admin"], false)])("denies unauthorized claim access", (viewer) => expect(claimMediaAllowed(viewer, claim)).toBe(false));
  it("requires a real parent claim even for staff", () => expect(claimMediaAllowed(actor("staff", ["owner"]), null)).toBe(false));
  it("preserves public active catalog but removes access when suspended", () => {
    expect(bazaarMediaAllowed(null, store, null, true)).toBe(true);
    expect(bazaarMediaAllowed(null, { ...store, status: "suspended" }, null, true)).toBe(false);
    expect(bazaarMediaAllowed(actor("store-owner"), { ...store, status: "suspended" }, "owner", false)).toBe(false);
  });
  it.each(["owner", "admin", "catalog", "fulfillment", "viewer"])("preserves current Bazaar %s membership", (role) => expect(bazaarMediaAllowed(actor("member"), store, role, false)).toBe(true));
  it("denies former/private viewers and suspended members; keeps legitimate draft preview", () => {
    expect(bazaarMediaAllowed(actor("former"), store, null, false)).toBe(false);
    expect(bazaarMediaAllowed(null, store, null, false)).toBe(false);
    expect(bazaarMediaAllowed(actor("member", [], false), store, "catalog", false)).toBe(false);
    expect(bazaarMediaAllowed(actor("member"), { ...store, status: "draft" }, "catalog", false)).toBe(true);
  });
  it("does not authorize suspended owner or admin through their retained role", () => {
    expect(currentStaff(actor("staff", ["admin"], false))).toBe(false);
    expect(currentStaff(actor("staff", ["owner"], false))).toBe(false);
  });
});

describe("bounded literal order audit", () => {
  it("defaults to 30 days and always supplies both bounds", () => {
    const range = auditRange({}, now);
    expect(Date.parse(range.until) - Date.parse(range.since)).toBe(30 * 86400000);
  });
  it("allows a full year but refuses a broader or reversed range", () => {
    expect(Date.parse(auditRange({ sinceDays: 366 }, now).since)).toBe(now - 366 * 86400000);
    expect(() => auditRange({ sinceDays: 367 }, now)).toThrow();
    expect(() => auditRange({ since: new Date(now + 1).toISOString() }, now)).toThrow();
  });
  it("quotes filter syntax and escapes LIKE operators instead of widening the OR", () => {
    const f = orderAuditFilter('x%,title.neq.a)"\\_');
    expect(f).toBe('order_number.ilike."%x\\\\%,title.neq.a)\\"\\\\\\\\\\\\_%",title.ilike."%x\\\\%,title.neq.a)\\"\\\\\\\\\\\\_%"');
  });
  it("rejects PostgREST star alias and control characters, and ignores blank input", () => {
    expect(() => orderAuditFilter("*")).toThrow();
    expect(() => orderAuditFilter("a\nfilter")).toThrow();
    expect(orderAuditFilter(" ")).toBeNull();
  });
});

describe("media references", () => {
  it("normalizes old storage locators without retaining their bearer query", () => {
    const result = storageObjectPath("https://storage.invalid/storage/v1/object/sign/stories/owner/photo.jpg?token=fixture", "stories");
    expect(result === "owner/photo.jpg").toBe(true);
    expect(mediaReference("story", "id").startsWith("/api/secure-media?")).toBe(true);
    expect(mediaReference("bazaar", "https://storage.invalid/storage/v1/object/sign/bazaar-media/owner/photo.jpg?token=fixture").includes("token")).toBe(false);
  });
  it.each(["../photo", "owner/../photo", "owner//photo", "owner\\photo", "https://evil.invalid/photo", "owner/photo?query"])("rejects noncanonical paths", (path) => expect(storageObjectPath(path, "stories")).toBeNull());
});

function betaDb(recent: boolean, count = 0, failure = false) {
  const inserts: unknown[] = [];
  const db = { from: () => ({ select: (_: string, opts?: unknown) => {
    const result = opts ? { count, error: failure ? {} : null } : { data: recent ? { id: "id" } : null, error: null };
    const q: any = { eq: () => q, gte: () => q, limit: () => q, maybeSingle: async () => result, then: (resolve: any) => Promise.resolve(result).then(resolve) };
    return q;
  }, insert: async (input: unknown) => { inserts.push(input); return { error: null }; } }) };
  return { db, inserts };
}
describe("beta enumeration", () => {
  const input = { email: "fixture@example.invalid", name: null, role: "buyer", message: null, ip_hash: "fixture", user_agent: null };
  it("returns identical success for new, duplicate and network-throttled requests", async () => {
    for (const [recent, count] of [[false, 0], [true, 0], [false, 10]] as const) {
      const { db, inserts } = betaDb(recent, count);
      expect(await recordBetaRequest(db, input, now)).toEqual({ ok: true });
      expect(inserts.length).toBe(!recent && count < 10 ? 1 : 0);
    }
  });
  it("fails closed when the rate-limit query fails", async () => {
    const { db, inserts } = betaDb(false, 0, true);
    await expect(recordBetaRequest(db, input, now)).rejects.toThrow("Request unavailable.");
    expect(inserts.length).toBe(0);
  });
});

describe("unapplied migration security contracts (no SQL execution)", () => {
  const sql = readFileSync("release-candidates/security-eight/0072_security_eight.sql", "utf8");
  it("revokes destructive RPC from all public application roles", () => {
    expect(sql.includes("REVOKE EXECUTE ON FUNCTION public.purge_old_perf_data() FROM PUBLIC,anon,authenticated;")).toBe(true);
    expect(sql.includes("GRANT EXECUTE ON FUNCTION public.purge_old_perf_data() TO service_role;")).toBe(true);
  });
  it("checks authoritative status before either privileged role mutation", () => {
    for (const name of ["admin_assign_role", "admin_remove_role"]) {
      const body = sql.split(`CREATE OR REPLACE FUNCTION public.${name}`)[1]?.split("$$;")[0] ?? "";
      expect(body.includes("IF NOT public.security_actor_active()")).toBe(true);
      expect(body.indexOf("IF NOT public.security_actor_active()") < body.indexOf(name === "admin_assign_role" ? "INSERT INTO public.user_roles" : "DELETE FROM public.user_roles")).toBe(true);
      expect(body.includes("Cannot modify owner roles")).toBe(true);
    }
    expect(sql.includes("u.banned_until <= now()")).toBe(true);
    expect(sql.includes("NOT public.is_user_suspended(auth.uid())")).toBe(true);
  });
  it("AND-gates old storage signers without changing private buckets or deleting media", () => {
    expect(sql.includes("AS RESTRICTIVE FOR SELECT TO PUBLIC\nUSING (bucket_id NOT IN ('bazaar-media','insurance-evidence','stories'))")).toBe(true);
    expect(/UPDATE\s+storage\.buckets/i.test(sql)).toBe(false);
    expect(/DELETE FROM\s+(?:storage\.objects|public\.(?:stories|orders|insurance_claims))/i.test(sql)).toBe(false);
  });
  it("has repeatable policy creation and fails on missing/private-bucket prerequisites", () => {
    const policyNames = [...sql.matchAll(/CREATE POLICY "([^"]+)"/g)].map((x) => x[1]);
    expect(policyNames.length).toBeGreaterThan(0);
    for (const name of policyNames) expect(sql.includes(`DROP POLICY IF EXISTS "${name}"`)).toBe(true);
    expect(sql.includes("Protected media buckets must already be private")).toBe(true);
    expect(sql.includes("Missing security prerequisite table")).toBe(true);
  });
  it("blocks anonymous beta reads and requires current reviewer authority", () => {
    expect(sql.includes("REVOKE ALL ON public.beta_access_requests FROM PUBLIC,anon;")).toBe(true);
    expect(sql.includes("Beta review requires current staff")).toBe(true);
    expect(sql.includes("AS RESTRICTIVE FOR ALL TO authenticated")).toBe(true);
  });
  it("preflights the actual store helper, row binding and existing mutation policies", () => {
    expect(sql.includes("to_regprocedure('public.bazaar_store_role_in(uuid,uuid,text[])') IS NULL")).toBe(true);
    expect(sql.includes("to_regprocedure('public.can_view_story(uuid,text,uuid)') IS NULL")).toBe(true);
    expect(sql.includes("('bazaar_store_members','store_id')")).toBe(true);
    expect(sql.includes("('insurance_claim_evidence','uploaded_by')")).toBe(true);
    expect(sql.includes("Bazaar upload/delete policies need separate review")).toBe(true);
    expect(sql.includes("ARRAY['owner','admin','catalog']")).toBe(true);
    expect(sql.includes("DROP POLICY IF EXISTS \"Bazaar staff upload own media\"")).toBe(false);
    expect(sql.includes("DROP POLICY IF EXISTS \"Bazaar uploader deletes own media\"")).toBe(false);
  });
});

describe("repository capability regression guards", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((p) => /\.(ts|tsx)$/.test(p) && !p.includes(".test.") && !p.includes("integrations/supabase/types.ts"));
  it("does not issue public or signed storage capabilities for the three protected buckets", () => {
    for (const file of files) {
      const source = readFileSync(`src/${file}`, "utf8");
      const capability = /\.from\(\s*["'](?:stories|bazaar-media|insurance-evidence)["']\s*\)\s*\.(?:createSignedUrls?|getPublicUrl)\s*\(/.test(source);
      expect(capability, `Protected bucket capability in ${file}`).toBe(false);
    }
  });
  it("has no application call to the maintenance purge RPC", () => {
    for (const file of files) expect(/\.rpc\(\s*["']purge_old_perf_data["']/.test(readFileSync(`src/${file}`, "utf8")), `Purge caller in ${file}`).toBe(false);
  });
});