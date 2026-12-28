import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { budgetPosition, effectiveCapCents, enrollMessage, founderBucket, founderReferralLink, founderTotals, placesLeft, founderAgreementMatches } from "./founderEnrollment";

describe("Founder enrollment rules", () => {
  it("requires the current published agreement before applying or accepting an invitation", () => {
    expect(founderAgreementMatches(2, 2)).toBe(true);
    expect(founderAgreementMatches(2, 1)).toBe(false);
    expect(founderAgreementMatches(null, null)).toBe(false);
    expect(founderAgreementMatches(2, null)).toBe(false);
  });
  it("builds the referral link from the code only", () => {
    expect(founderReferralLink(" ab12cd34 ")).toBe("https://pullbidlive.com/?ref=AB12CD34");
  });
  it("counts each founder once: removed, suspended, active or inactive", () => {
    expect(founderBucket({ status: "active", ownerSuspended: false, removed: false })).toBe("active");
    expect(founderBucket({ status: "grace", ownerSuspended: false, removed: false })).toBe("active");
    expect(founderBucket({ status: "active", ownerSuspended: true, removed: false })).toBe("suspended");
    expect(founderBucket({ status: "fraud_hold", ownerSuspended: false, removed: false })).toBe("suspended");
    expect(founderBucket({ status: "terminated", ownerSuspended: false, removed: false })).toBe("inactive");
    expect(founderBucket({ status: "active", ownerSuspended: true, removed: true })).toBe("removed");
    expect(founderTotals([{ status: "active", ownerSuspended: false, removed: false }, { status: "suspended", ownerSuspended: false, removed: false }, { status: "active", ownerSuspended: true, removed: false }]))
      .toEqual({ total: 3, active: 1, inactive: 1, suspended: 1, removed: 0 });
  });
  it("treats no limit as unlimited and never reports negative places", () => {
    expect(placesLeft(null, 5000)).toBeNull();
    expect(placesLeft(1000, 3)).toBe(997);
    expect(placesLeft(2, 9)).toBe(0);
  });
  it("uses a Legendary Founder's $1,000 limit instead of the $500 program limit", () => {
    expect(effectiveCapCents(100_000, 50_000)).toBe(100_000);
    expect(effectiveCapCents(null, 50_000)).toBe(50_000);
    expect(effectiveCapCents(0, 50_000)).toBe(0);
  });
  it("reports the monthly budget without inventing one", () => {
    expect(budgetPosition(null, 1234)).toEqual({ budgetCents: null, spentCents: 1234, remainingCents: null, over: false });
    expect(budgetPosition(250_000, 60_000)).toEqual({ budgetCents: 250_000, spentCents: 60_000, remainingCents: 190_000, over: false });
    expect(budgetPosition(1000, 1500).over).toBe(true);
  });
  it("never shows a raw refusal code", () => {
    expect(enrollMessage("closed")).toMatch(/closed/);
    expect(enrollMessage("something_new")).toBe("That could not be completed.");
  });
});

describe("Founder Owner steps are Owner-only on the server", () => {
  const fns = readFileSync("src/lib/founderProgram.functions.ts", "utf8");
  const server = readFileSync("src/lib/founderEnrollment.server.ts", "utf8");
  const ownerFns = ["getFounderEnrollmentFn", "decideFounderApplicationFn", "inviteFounderFn", "manageFounderFn", "setFounderEnrollmentFn"];
  it.each(ownerFns)("%s needs sign-in and the unlocked personal staff code", (name) => {
    const body = fns.slice(fns.indexOf(`export const ${name} `)).split("\nexport const ")[0] ?? "";
    expect(body).toContain("requireSupabaseAuth");
    expect(body).toContain("assertStaffCodeUnlocked(context.supabase)");
  });
  it.each(["ownerEnrollment", "ownerDecideApplication", "ownerInvite", "ownerManage", "ownerSetEnrollment"])("%s rechecks the Owner role before anything else", (name) => {
    const body = server.slice(server.indexOf(`export async function ${name}(`)).split("\nexport async function ")[0] ?? "";
    expect(body.indexOf("await requireOwner(actor)")).toBeGreaterThan(-1);
    const firstUse = Math.min(...["db.", "call("].map((k) => body.indexOf(k)).filter((i) => i >= 0));
    expect(body.indexOf("await requireOwner(actor)")).toBeLessThan(firstUse);
  });
  it("never lets an actor decide or manage their own record", () => {
    expect(server).toMatch(/SELF = "Nobody decides or manages their own Founder record\."/);
  });
  it("member steps take the member from the session, never from the request", () => {
    for (const name of ["applyFounderFn", "answerFounderInviteFn", "withdrawFounderApplicationFn"]) {
      const body = fns.slice(fns.indexOf(`export const ${name} `)).split("\nexport const ")[0] ?? "";
      expect(body).toContain("context.userId");
      expect(body).not.toMatch(/userId: z\./);
    }
  });
});
