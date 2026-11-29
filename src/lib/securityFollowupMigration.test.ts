import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const sql = readFileSync("release-candidates/security-followup/0076_security_authorization_followup.sql", "utf8");
const body = (name: string) => sql.split(`CREATE OR REPLACE FUNCTION public.${name}(`)[1]?.split("$$;")[0] ?? "";

describe("unapplied follow-up SQL contracts, not live database execution", () => {
  it("fails before changes on unknown prerequisites or changed trade function bodies", () => {
    expect(sql.indexOf("Apply reviewed 0072, 0074 and 0075 prerequisites first")).toBeLessThan(sql.indexOf("DO $writes$"));
    expect(sql).toContain("md5(prosrc) IN(r.baseline_hash,r.revised_hash)");
    expect(sql).toContain("udt_name='_text'");
  });
  it("records exact rerun fingerprints for all three replacement trade bodies", () => {
    for (const name of ["trade_create", "trade_action", "trade_staff_action"]) {
      const statement = sql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$[\\s\\S]*?\\$\\$;`))?.[0];
      if (!statement) throw new Error("Replacement missing");
      const source = statement.split("$$")[1]; if (!source) throw new Error("Body missing");
      expect(sql).toContain(createHash("md5").update(source).digest("hex"));
    }
  });
  it("seals caller table and column writes without opening existing participant reads", () => {
    expect(sql).toContain("ARRAY['queue_offers','trades','trade_items','trade_issues','trade_card_locks']");
    expect(sql).toContain("REVOKE INSERT,UPDATE,DELETE ON public.%I FROM PUBLIC,anon,authenticated");
    expect(sql).toContain("REVOKE INSERT (%s), UPDATE (%s)");
    expect(sql).toContain("AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false)");
    expect(sql).not.toContain("DISABLE ROW LEVEL SECURITY");
    expect(sql).not.toContain("GRANT SELECT ON public.trades TO anon");
  });
  it("checks active identity and both owner/card privacy before copying a counterpart card", () => {
    const fn = body("trade_create");
    expect(fn).toContain("public.security_actor_active() IS DISTINCT FROM true");
    expect(fn).toContain("public.can_view_vault_owner(c.user_id,uid) IS DISTINCT FROM true");
    expect(fn).toContain("public.can_view_vault(c.user_id,coalesce(c.visibility,'private'),uid) IS DISTINCT FROM true");
    expect(fn.indexOf("public.can_view_vault_owner")).toBeLessThan(fn.indexOf("INSERT INTO trade_items"));
    expect(fn).toContain("c.user_id<>p_to");
  });
  it("keeps participant action and independent receipt rules and restricts staff actions", () => {
    expect(body("trade_action")).toContain("uid NOT IN(t.from_user,t.to_user)");
    expect(body("trade_action")).toContain("public.security_actor_active() IS DISTINCT FROM true");
    expect(body("trade_action")).toContain("t.to_received_at IS NOT NULL");
    expect(body("trade_staff_action")).toContain("public.security_current_staff(ARRAY['owner','admin']::public.app_role[]) IS DISTINCT FROM true");
    expect(body("trade_staff_action")).toContain("t.status IN ('completed','cancelled','countered')");
  });
  it("adds an AND gate for mixed-audience chat and binds posted user identity", () => {
    expect(sql).toContain('"Chat reads require current audience"');
    expect(sql).toContain('CREATE POLICY "Chat audience-scoped read" ON public.chat_messages FOR SELECT TO anon,authenticated');
    expect(sql).toContain("AS RESTRICTIVE FOR SELECT TO PUBLIC");
    expect(sql).toContain("WHEN auth.uid() IS NULL THEN false");
    expect(sql).toContain("WITH CHECK(user_id=auth.uid() AND public.security_actor_active()");
    expect(body("can_see_mod_chat")).toContain("public.is_stream_staff(_stream_id,auth.uid())");
  });
  it("normalizes existing image arrays internally and exposes no guest association capability", () => {
    expect(body("security_bazaar_media_products")).toContain("unnest(coalesce(p.images,ARRAY[]::text[]))");
    expect(body("security_bazaar_media_products")).toContain("SELECT DISTINCT ON (p.store_id)");
    expect(body("security_bazaar_media_products")).toContain("ORDER BY p.store_id,(p.status='published') DESC NULLS LAST,p.id LIMIT 2");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.security_bazaar_media_products(uuid,text) FROM PUBLIC,anon,authenticated");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.security_bazaar_media_products(uuid,text) TO service_role");
  });
  it("does not rewrite settled records, alter buckets or remove the media proxy gate", () => {
    expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM) public\.(?:orders|bazaar_orders|stories|insurance_claims)/);
    expect(sql).not.toContain("UPDATE storage.buckets");
    expect(sql).not.toContain('DROP POLICY IF EXISTS "Protected media must use authorization proxy"');
    expect(sql.trim().endsWith("COMMIT;")).toBe(true);
  });
});