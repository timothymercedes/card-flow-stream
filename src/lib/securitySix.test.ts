import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const file = readdirSync("drizzle/migrations").find((f) => f.endsWith("_security_0077_six_findings.sql"))!;
const sql = readFileSync(`drizzle/migrations/${file}`, "utf8");

describe("0077 six-finding database controls", () => {
  it("is the applied copy of the isolated-tested migration", () => {
    expect(file).toBeTruthy();
    expect(readFileSync("scripts/security/0077/0077_six_findings.sql", "utf8").trim()).toBe(sql.replace(/^--> statement-breakpoint\n?/gm, "").trim());
  });
  it("locks sold vault cards against client changes", () => {
    expect(sql).toContain("CREATE TRIGGER a_security_vault_sale_state BEFORE INSERT OR UPDATE ON public.vault_cards");
    expect(sql).toContain("RAISE EXCEPTION 'Sold cards are locked'");
  });
  it("keeps credits server-granted with a single-use trusted grant and append-only ledger", () => {
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.award_credits(bigint,text,text,text) FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("PERFORM set_config('pullbid.trusted_credit_grant', '', true);");
    expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.credit_wallets, public.credit_transactions FROM anon, authenticated;");
  });
  it("forces client stories to pending and limits approval to active reviewers other than the poster", () => {
    expect(sql).toContain("NEW.moderation_status := 'pending';");
    expect(sql).toContain("OLD.user_id IS DISTINCT FROM auth.uid()");
  });
  it("revokes derived moderator grants on withdrawal and retires direct break-slot inserts without deleting rows", () => {
    expect(sql).toContain("AFTER UPDATE OR DELETE ON public.stream_collab_invites");
    expect(sql).toContain('DROP POLICY IF EXISTS "Buyers claim break slot with paid order" ON public.break_slots;');
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.break_slots/i);
  });
});
