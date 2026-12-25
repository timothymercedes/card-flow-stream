// Every scheduled endpoint that uses the shared check must refuse an
// unauthorized caller before any database, payment, email or push work, and
// must run for the managed scheduler's Bearer credential.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const effects = vi.hoisted(() => ({ calls: [] as string[] }));
const record = (name: string) => (..._args: unknown[]) => { effects.calls.push(name); };

vi.mock("@/integrations/supabase/client.server", () => {
  const chain = (path: string): any =>
    new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === "then") return (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve);
        return chain(`${path}.${String(prop)}`);
      },
      apply: () => { effects.calls.push(`db:${path}`); return chain(path); },
    });
  return { supabaseAdmin: chain("admin") };
});
vi.mock("@/lib/offers.functions", () => ({ expireOffersInternal: async () => { record("expireOffers")(); return { expired: 0 }; } }));
// Never reach the payment provider from a unit test.
vi.mock("@/lib/payoutControl.server", () => ({ controlHere: async () => null, runPayoutControlMonitor: async () => ({}), payoutControlEnforcedHere: async () => false }));
vi.mock("@/lib/stripe-reconcile.server", () => ({ reconcileStripeCharges: async () => { record("stripeReconcile")(); return { checked: 0 }; } }));
vi.mock("@/lib/shippingMargin.server", () => ({ syncPendingLabelRefunds: async () => { record("labelRefunds")(); return null; } }));
vi.mock("@/lib/shippoClient.server", () => ({ getShippoRefund: async () => { record("shippo")(); return null; } }));
vi.mock("@/server/push.server", () => ({ sendPushToUsers: async () => { record("push")(); } }));
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: async () => { record("templateEmail")(); } }));
vi.mock("@/lib/email-templates/registry", () => ({ TEMPLATES: {} }));

const ENDPOINTS = [
  "expire-offers",
  "shipping-reminders",
  "financial-reconciliation",
  "fraud-sweep",
  "stripe-reconciliation",
  "show-reminders",
  "daily-buyer-digest",
  "withdrawal-sender",
  "payout-control-monitor",
  "pickup-safe-exit",
  "live-tracking-sync",
  "seller-tier-review",
  "bazaar-auto-fulfill",
] as const;

const MANAGED = "managed-fixture";
const PREVIOUS = "managed-previous-fixture";
const LEGACY = "legacy-fixture";
const KEYS = ["LOVABLE_CRON_SECRET", "LOVABLE_CRON_SECRET_PREVIOUS", "CRON_SECRET"];
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  process.env["LOVABLE_CRON_SECRET"] = MANAGED;
  process.env["LOVABLE_CRON_SECRET_PREVIOUS"] = PREVIOUS;
  process.env["CRON_SECRET"] = LEGACY;
});
afterAll(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
beforeEach(() => { effects.calls = []; });

async function post(name: string, headers: Record<string, string>): Promise<Response> {
  const mod: any = await import(`../routes/api/public/hooks/${name}.ts`);
  const handler = mod.Route.options.server.handlers.POST;
  const request = new Request(`https://example.invalid/api/public/hooks/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: "{}",
  });
  return handler({ request, params: {}, context: {} });
}

describe.each(ENDPOINTS)("scheduled endpoint %s", (name) => {
  it.each([
    ["no credential", {}],
    ["a wrong Bearer token", { authorization: "Bearer not-the-secret" }],
    ["a wrong x-cron-secret", { "x-cron-secret": "not-the-secret" }],
    ["a non-Bearer scheme", { authorization: `Basic ${MANAGED}` }],
  ])("refuses %s with no side effects", async (_label, headers) => {
    const res = await post(name, headers as Record<string, string>);
    expect(res.status).toBe(401);
    expect(await res.text()).toBe('{"error":"unauthorized"}');
    expect(effects.calls).toEqual([]);
  });

  it.each([
    ["the managed scheduler Bearer credential", { authorization: `Bearer ${MANAGED}` }],
    ["the previous managed credential during rotation", { authorization: `Bearer ${PREVIOUS}` }],
    ["the legacy x-cron-secret header", { "x-cron-secret": LEGACY }],
  ])("runs for %s", async (_label, headers) => {
    const res = await post(name, headers as Record<string, string>);
    expect(res.status).not.toBe(401);
    expect(res.status).toBeLessThan(500);
    expect(effects.calls.length).toBeGreaterThan(0);
  });
});
