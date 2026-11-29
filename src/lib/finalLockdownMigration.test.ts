import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const sql = readFileSync("release-candidates/security-lockdown/0075_final_security_lockdown.sql", "utf8");
const fn = (name: string) => sql.split(`CREATE OR REPLACE FUNCTION public.${name}`)[1]?.split("$$;")[0] ?? "";
describe("unapplied final lockdown SQL contracts (static, not database execution)", () => {
  it("fails before writes when prior account/chat/media prerequisites are missing", () => {
    expect(sql.indexOf("Apply reviewed 0072 and 0074 prerequisites first")).toBeLessThan(sql.indexOf("DO $financial$"));
    expect(sql).toContain("Restrictive private-media byte proxy must remain enforced");
    expect(sql).toContain("Historical break ownership needs separate review");
    expect(sql).toContain("Historical duplicate slots need separate review");
  });
  it("closes table and individual-column financial identity writes without weakening RLS", () => {
    expect(sql).toContain("ARRAY['stripe_accounts','buyer_payment_methods']");
    expect(sql).toContain("REVOKE INSERT,UPDATE,DELETE ON public.%I FROM PUBLIC,anon,authenticated");
    expect(sql).toContain("REVOKE INSERT (%s), UPDATE (%s)");
    expect(sql).toContain("AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false)");
    expect(sql).not.toContain("DISABLE ROW LEVEL SECURITY");
  });
  it("preserves published active shopping and current authorized team draft review", () => {
    const body = fn("security_catalog_visible");
    expect(body).toContain("_status='published'"); expect(body).toContain("s.status='active'");
    expect(body).toContain("WHEN auth.uid() IS NULL THEN false");
    expect(body).toContain("s.owner_id=auth.uid()"); expect(body).toContain("ARRAY['owner','admin']");
    expect(body).toContain("ARRAY['owner','admin','catalog','fulfillment','viewer']"); expect(sql).toContain('"Variant parent publication AND owner boundary"');
  });
  it("prevents paid-order replay/direct insert despite existing permissive slot policies", () => {
    expect(sql).toContain("REVOKE INSERT ON public.break_slots FROM PUBLIC,anon,authenticated");
    expect(sql).toContain("AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false)");
    expect(fn("security_break_identity_guard")).toContain("SECURITY INVOKER");
    expect(fn("security_break_identity_guard")).toContain("current_user<>");
    for (const key of ["order_id", "stream_id", "buyer_id", "slot_number", "amount"]) expect(fn("security_break_identity_guard")).toContain(`NEW.${key} IS DISTINCT FROM OLD.${key}`);
  });
  it("bounds claims at ten, rejects duplicates/out-of-range, and serializes the actual inventory", () => {
    const body = fn("claim_break_slots");
    expect(body).toContain("_buyer uuid := auth.uid()"); expect(body).toContain("public.security_actor_active()");
    expect(body).toContain("cardinality(_slot_numbers) NOT BETWEEN 1 AND 10");
    expect(body).toContain("count(DISTINCT n)"); expect(body).toContain("n NOT BETWEEN 1 AND _slot_count");
    expect(body.indexOf("FOR UPDATE")).toBeLessThan(body.indexOf("INSERT INTO public.orders"));
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS security_break_stream_slot_unique");
  });
  it("keeps new reservations unpaid until existing checkout settles their exact new order", () => {
    const body = fn("claim_break_slots");
    expect(body).toContain("THEN 'awaiting_payment' ELSE 'paid' END");
    expect(body).toContain("THEN NULL ELSE now() END"); expect(body).toContain("RETURNING id INTO _order_id");
    expect(body).toContain("b.order_id=_order_id) <> cardinality(_nums)");
    expect(body).toContain("sum(b.amount)"); expect(body).toContain("Break entitlement reconciliation failed");
  });
  it("paid read and forged wheel-write gate both require real payment and matching parties", () => {
    for (const name of ["get_paid_break_slots", "security_break_reveal_guard"]) {
      const body = fn(name); expect(body).toContain("o.payment_status='paid'"); expect(body).toContain("o.paid_at IS NOT NULL");
      expect(body).toContain("o.buyer_id=b.buyer_id"); expect(body).toContain("o.stream_id=b.stream_id"); expect(body).toContain("o.seller_id=");
      expect(body).toContain("public.security_actor_active()"); expect(body).toContain("auth.uid()");
    }
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.get_paid_break_slots(uuid) FROM PUBLIC,anon");
  });
  it("is transaction-contained and repeatable without deleting evidence or changing existing media/chat safeguards", () => {
    expect(sql.trim().endsWith("COMMIT;")).toBe(true); expect(sql).toContain("BEGIN;");
    expect(sql).toContain("DROP TRIGGER IF EXISTS security_break_identity");
    expect(sql).toContain("DROP POLICY IF EXISTS"); expect(sql).not.toMatch(/DELETE FROM public\./);
    expect(sql).not.toContain('DROP POLICY IF EXISTS "Protected media must use authorization proxy"');
    expect(sql).not.toContain("ALTER PUBLICATION");
  });
});
