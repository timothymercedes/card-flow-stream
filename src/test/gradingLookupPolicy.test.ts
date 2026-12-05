import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  isFreshOwnRecord,
  isVaultCardId,
  SAVED_RECORD_REUSE_MS,
  certProblem, lookupQuotaProblem, registerCertificate, LOOKUPS_PER_DAY, LOOKUPS_PER_HOUR,
  type CertRow, type CertStore,
} from "../../supabase/functions/grading-lookup/policy";

/** In-memory stand-in with the same unique (grader, cert_number) rule as the database. */
function memoryStore() {
  const rows = new Map<string, CertRow>();
  const key = (g: string, c: string) => `${g}:${c}`;
  const store: CertStore = {
    ownerOf: async (g, c) => rows.get(key(g, c))?.user_id ?? null,
    insert: async (row) => {
      await Promise.resolve(); // let simultaneous callers interleave
      if (rows.has(key(row.grader, row.cert_number))) return "conflict";
      rows.set(key(row.grader, row.cert_number), row);
      return "inserted";
    },
    refreshOwn: async (userId, g, c, fields) => {
      const row = rows.get(key(g, c));
      if (!row || row.user_id !== userId) return 0;
      rows.set(key(g, c), { ...row, ...fields });
      return 1;
    },
  };
  return { rows, store };
}
const row = (user: string, card: string, grade = "10"): CertRow => ({
  vault_card_id: card, user_id: user, grader: "psa", cert_number: "12345678", grade,
  pop_data: {}, slab_image_url: null, raw: {}, verified_at: "2026-12-05T00:00:00Z",
});

describe("graded certificate ownership", () => {
  it("gives the certificate to the first member and refuses everyone after", async () => {
    const { rows, store } = memoryStore();
    expect(await registerCertificate(store, row("alice", "card-a"))).toBe("registered");
    expect(await registerCertificate(store, row("bob", "card-b"))).toBe("taken");
    expect(rows.get("psa:12345678")).toMatchObject({ user_id: "alice", vault_card_id: "card-a" });
  });
  it("never reassigns when two members register the same certificate at the same instant", async () => {
    for (let round = 0; round < 25; round++) {
      const { rows, store } = memoryStore();
      const outcomes = await Promise.all([registerCertificate(store, row("alice", "card-a")), registerCertificate(store, row("bob", "card-b"))]);
      expect([...outcomes].sort()).toEqual(["registered", "taken"]);
      const winner = outcomes[0] === "registered" ? "alice" : "bob";
      expect(rows.get("psa:12345678")?.user_id).toBe(winner);
    }
  });
  it("lets the owner refresh their own certificate without changing who owns it", async () => {
    const { rows, store } = memoryStore();
    await registerCertificate(store, row("alice", "card-a", "9"));
    expect(await registerCertificate(store, row("alice", "card-a2", "10"))).toBe("refreshed");
    expect(rows.get("psa:12345678")).toMatchObject({ user_id: "alice", vault_card_id: "card-a2", grade: "10" });
  });
  it("reports a failure instead of guessing when the save or the owner check fails", async () => {
    const { store } = memoryStore();
    expect(await registerCertificate({ ...store, insert: async () => "error" }, row("alice", "card-a"))).toBe("failed");
    expect(await registerCertificate({ ...store, insert: async () => "conflict", ownerOf: async () => null }, row("alice", "card-a"))).toBe("failed");
  });
  it("refuses a stale owner refresh without rewriting the winning registration", async () => {
    const { rows, store } = memoryStore();
    await registerCertificate(store, row("bob", "card-b", "9"));
    // A stale ownership read cannot authorize the subsequent write: refreshOwn
    // must still match the verified caller against the row at write time.
    const staleRead: CertStore = { ...store, ownerOf: async () => "alice" };
    expect(await registerCertificate(staleRead, row("alice", "card-a", "10"))).toBe("failed");
    expect(rows.get("psa:12345678")).toMatchObject({ user_id: "bob", vault_card_id: "card-b", grade: "9" });
  });
  it("the function saves with a plain insert and settles ownership before the paid lookup", () => {
    const source = readFileSync("supabase/functions/grading-lookup/index.ts", "utf8");
    expect(source).not.toContain(".upsert(");
    expect(source).not.toContain("onConflict");
    const paidLookup = source.indexOf("await lookupPsa(cert)");
    expect(source.indexOf("already registered to another collector")).toBeLessThan(paidLookup);
    expect(source.indexOf("lookupQuotaProblem(")).toBeLessThan(paidLookup);
    expect(source.indexOf("certProblem(grader, cert)")).toBeLessThan(paidLookup);
    expect(source).toContain('.eq("user_id", owner)');
  });
});

describe("certificate lookup limits", () => {
  it("allows up to 10 an hour and 30 a day, counting the current attempt", () => {
    expect(LOOKUPS_PER_HOUR).toBe(10);
    expect(LOOKUPS_PER_DAY).toBe(30);
    expect(lookupQuotaProblem({ lastHour: 1, lastDay: 1 })).toBeNull();
    expect(lookupQuotaProblem({ lastHour: 10, lastDay: 30 })).toBeNull();
  });
  it("refuses the 11th in an hour and the 31st in a day", () => {
    expect(lookupQuotaProblem({ lastHour: 11, lastDay: 11 })).toMatch(/per hour/);
    expect(lookupQuotaProblem({ lastHour: 1, lastDay: 31 })).toMatch(/today's limit/);
  });
  it("refuses when the count could not be read", () => {
    expect(lookupQuotaProblem({ lastHour: Number.NaN, lastDay: 3 })).toMatch(/temporarily unavailable/);
    expect(lookupQuotaProblem({ lastHour: 3, lastDay: Number.NaN })).toMatch(/temporarily unavailable/);
  });
  it("refuses certificate numbers that are not plausible before any lookup", () => {
    expect(certProblem("psa", "12345678")).toBeNull();
    for (const bad of ["", "1234", "12a45678", "../../cert/1", "1".repeat(13), "123 456"]) expect(certProblem("psa", bad), bad).not.toBeNull();
    expect(certProblem("cgc", "4012345-001")).toBeNull();
    expect(certProblem("bgs", "x/../y")).not.toBeNull();
  });
});

describe("held database rules for certificates", () => {
  const sql = readFileSync("release-candidates/security-grading-address/apply.sql", "utf8");
  it("lets nobody but the server write certificates and freezes their owner", () => {
    expect(sql).toContain("REVOKE ALL ON public.graded_cards FROM anon");
    expect(sql).toContain("REVOKE INSERT, UPDATE ON public.graded_cards FROM authenticated");
    expect(sql).toContain("NEW.user_id IS DISTINCT FROM OLD.user_id");
    expect(sql).toContain("A registered certificate cannot be reassigned");
  });
  it("no longer carries the order-address rules (moved to security-order-addresses)", () => {
    expect(sql).not.toMatch(/orders|order_address_archive/);
  });
});

describe("certificate lookups are tied to the member's own Vault card", () => {
  const source = readFileSync("supabase/functions/grading-lookup/index.ts", "utf8");
  it("refuses a lookup that names no Vault card", () => {
    expect(isVaultCardId("")).toBe(false);
    expect(isVaultCardId("null")).toBe(false);
    expect(isVaultCardId("3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b")).toBe(true);
  });
  it("checks the card and its owner before the quota claim and the paid lookup", () => {
    const card = source.indexOf("isVaultCardId(vault_card_id)");
    const owner = source.indexOf('.eq("id", vault_card_id).eq("user_id", userId)');
    const claim = source.indexOf("GRADING_LOOKUP_EVENT, actor_id");
    const paid = source.indexOf("await lookupPsa(cert)");
    expect(card).toBeGreaterThan(-1);
    expect(owner).toBeGreaterThan(card);
    expect(claim).toBeGreaterThan(owner);
    expect(paid).toBeGreaterThan(claim);
    expect(source).not.toContain("if (vault_card_id)");
  });
  it("answers the owner's recent certificate from the saved record instead of a new lookup", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    expect(isFreshOwnRecord("2026-12-05T01:00:00Z", now)).toBe(true);
    expect(isFreshOwnRecord("2026-12-04T11:59:00Z", now)).toBe(false);
    expect(isFreshOwnRecord("2026-12-06T00:00:00Z", now)).toBe(false);
    expect(isFreshOwnRecord(null, now)).toBe(false);
    expect(SAVED_RECORD_REUSE_MS).toBe(24 * 3600_000);
  });
  it("never sends the grader's full record to the browser", () => {
    expect(source).not.toContain("...result }");
    expect(source).not.toMatch(/json\(\{[^}]*raw/);
  });
});
