import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { carrierKey, liveSwitchesOutsideProduction, outboundBlocked, outsideProduction, realCredentialsOutsideProduction } from "@/lib/teamTestEnvironment";
import { easyPostKey } from "@/lib/easypost.server";

// Owner rule (Dec 31 2026): a preview or a draft can never use the live payment, postage, email, text or push
// credentials or cause a real outside effect, whatever is stored in its settings. Production itself is untouched.
const LIVE = { SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co" };
const DRAFT = { SUPABASE_URL: "http://127.0.0.1:8001" };
const COPY = { SUPABASE_URL: "https://abcdefghijklmnop.supabase.co" };
const REAL = { STRIPE_SECRET_KEY: "sk_live_x", STRIPE_LIVE_API_KEY: "x", EASYPOST_API_KEY: "EZAKreal", EASYPOST_LIVE_RELEASED: "true", SHIPPO_API_KEY: "shippo_live_x", TWILIO_API_KEY: "x", FCM_SERVICE_ACCOUNT: "{}", VAPID_PRIVATE_KEY: "x", CJ_API_KEY: "x", LIVE_SELLER_SALES_RELEASED: "true", LIVE_WITHDRAWAL_SENDER_RELEASED: "true" };

describe("a draft or separate test copy holding real credentials", () => {
  for (const [name, base] of [["draft", DRAFT], ["separate copy", COPY]] as const) {
    const env = { ...base, ...REAL };
    it(`${name}: is recognised as outside the app's own backend`, () => { expect(outsideProduction(env)).toBe(true); });
    it(`${name}: never gets a real postage key`, () => {
      expect(carrierKey(env)).toBeUndefined();
      expect(easyPostKey(env, () => true)).toBeNull();
      expect(easyPostKey({ ...env, EASYPOST_TEST_API_KEY: "EZTKtest" }, () => true)).toEqual({ key: "EZTKtest", mode: "test" });
    });
    it(`${name}: never sends texts, push alerts or supplier orders`, () => { expect(outboundBlocked(env)).toBe(true); });
    it(`${name}: reports the stray credentials and switches by name only`, () => {
      expect(realCredentialsOutsideProduction(env)).toEqual(["STRIPE_SECRET_KEY", "STRIPE_LIVE_API_KEY", "EASYPOST_API_KEY", "SHIPPO_API_KEY", "TWILIO_API_KEY", "FCM_SERVICE_ACCOUNT", "VAPID_PRIVATE_KEY", "CJ_API_KEY"]);
      expect(liveSwitchesOutsideProduction(env)).toEqual(["LIVE_SELLER_SALES_RELEASED", "LIVE_WITHDRAWAL_SENDER_RELEASED", "EASYPOST_LIVE_RELEASED"]);
      expect(JSON.stringify([realCredentialsOutsideProduction(env), liveSwitchesOutsideProduction(env)])).not.toMatch(/sk_live|EZAK|shippo_live/);
    });
  }
  it("test keys are not reported as stray", () => {
    expect(realCredentialsOutsideProduction({ ...DRAFT, STRIPE_SECRET_KEY: "sk_test_x", SHIPPO_API_KEY: "shippo_test_x", EASYPOST_API_KEY: "EZTKx" })).toEqual([]);
  });
});

describe("the published site keeps working exactly as before", () => {
  const env = { ...LIVE, ...REAL };
  it("is not treated as a test environment, and nothing is reported", () => {
    expect(outsideProduction(env)).toBe(false); expect(outboundBlocked(env)).toBe(false);
    expect(realCredentialsOutsideProduction(env)).toEqual([]); expect(liveSwitchesOutsideProduction(env)).toEqual([]);
  });
  it("keeps its real postage keys on the published site and for its own scheduled work", () => {
    expect(carrierKey(env)).toBe("shippo_live_x");
    expect(carrierKey(env, null)).toBe("shippo_live_x");
    expect(easyPostKey(env, () => true)).toEqual({ key: "EZAKreal", mode: "production" });
  });
  it("an address that cannot be read is never treated as a test environment", () => {
    expect(outsideProduction({ ...REAL })).toBe(false);
    expect(carrierKey({ ...REAL })).toBe("shippo_live_x");
  });
});

describe("a preview that works on the real records", () => {
  const env = { ...LIVE, ...REAL };
  it("never gets a real postage key", () => {
    expect(carrierKey(env, false)).toBeUndefined();
    expect(carrierKey({ ...env, SHIPPO_API_KEY: "shippo_test_x" }, false)).toBe("shippo_test_x");
  });
});

// Every file that touches one of these credentials must ask one of the shared rules. A new file that reads a
// credential fails this test until it is listed here with the rule it asks, so a stored key alone is never enough.
const CREDENTIALS = /STRIPE_SECRET_KEY|STRIPE_LIVE_API_KEY|EASYPOST_API_KEY|SHIPPO_API_KEY|SHIPPO_LIVE_API_KEY|TWILIO_API_KEY|FCM_SERVICE_ACCOUNT|VAPID_PRIVATE_KEY|sendLovableEmail\(|CJ_API_KEY/;
const GUARDED: Record<string, RegExp> = {
  "src/lib/paymentClients.server.ts": /outsideProduction\(process\.env\)[\s\S]*currentPaymentMode\(\) !== 'live' \|\| outsideProduction/,
  "src/lib/easypost.server.ts": /!outsideProduction\(env\) && siteAllows/,
  "src/lib/teamTestEnvironment.ts": /outsideProduction\(env\) && !test/,
  "src/lib/shippo.functions.ts": /carrierKey\(process\.env, notPreviewOrUnknown\(\)\)/,
  "src/lib/email-templates/send-email.ts": /outsideProduction\(process\.env\)[\s\S]*previewOnLiveRecords\(\)/,
  "src/server/sms.server.ts": /outboundBlocked\(process\.env\)[\s\S]*previewOnLiveRecords\(\)/,
  "src/server/push.server.ts": /outboundBlocked\(process\.env\)[\s\S]*previewOnLiveRecords\(\)/,
  "src/server/fcm.server.ts": /previewOnLiveRecords\(\)[\s\S]*outboundBlocked\(process\.env\)/,
  "src/lib/suppliers/cjAdapter.server.ts": /outboundBlocked\(process\.env\)/,
  "src/lib/cjSupplier.functions.ts": /outboundBlocked\(process\.env\)/,
  "src/lib/teamLiveShipping.ts": /teamTestBackend\(env\)/,
  // One authorised Team Testing order only, checked before every call.
  "src/lib/teamLiveTracking.server.ts": /assertLiveShippingEnvironment\(process\.env/,
};
// These only read a key's kind (test or live) to label records or report status; they make no provider call with it.
const READS_KIND_ONLY = new Set(["src/lib/shippingMargin.server.ts", "src/lib/shippingShortfall.server.ts", "src/lib/shippingProviders.server.ts", "src/routes/api/public/hooks/shippo-tracking.ts", "src/lib/buyerDelivery.server.ts", "src/lib/offers.functions.ts"]);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!["test", "integrations", "i18n"].includes(name)) files(p, out); }
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("every credential user asks the shared rule", () => {
  const users = files("src").filter((f) => CREDENTIALS.test(readFileSync(f, "utf8")));
  it("no file reads a real-effect credential without being registered here", () => {
    expect(users.filter((f) => !GUARDED[f] && !READS_KIND_ONLY.has(f))).toEqual([]);
  });
  it("each registered file still contains its rule", () => {
    for (const [file, rule] of Object.entries(GUARDED)) expect(rule.test(readFileSync(file, "utf8")), file).toBe(true);
  });
  it("the status-only readers never call a provider with a key they read themselves", () => {
    for (const f of READS_KIND_ONLY) {
      const s = readFileSync(f, "utf8");
      expect(/Authorization:\s*`(ShippoToken|Bearer) \$\{process\.env/.test(s), f).toBe(false);
    }
  });
});
