import { afterEach, describe, expect, it, vi } from "vitest";
import { REQUEST_STORE_KEY, previewOnLiveRecords } from "@/lib/paymentClients.server";

const LIVE_RECORDS = { SUPABASE_URL: "https://yklpitgmqyclscnsswte.supabase.co" };
const key = Symbol.for(REQUEST_STORE_KEY);
const serve = (url: string | null) => { (globalThis as Record<symbol, unknown>)[key] = { getStore: () => (url ? { h3Event: { req: { url } } } : undefined) }; };

describe("a preview on the app's real records sends nothing to members", () => {
  afterEach(() => { delete (globalThis as Record<symbol, unknown>)[key]; vi.unstubAllEnvs(); });

  it("is recognised only from a known preview address", () => {
    vi.stubEnv("DEV", false);
    serve("https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/orders");
    expect(previewOnLiveRecords(LIVE_RECORDS)).toBe(true);
  });
  it("never silences the published site", () => {
    vi.stubEnv("DEV", false);
    for (const host of ["pullbidlive.com", "www.pullbidlive.com", "card-flow-stream.lovable.app", "project--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app"]) {
      serve(`https://${host}/api/public/hooks/shipping-reminders`);
      expect(previewOnLiveRecords(LIVE_RECORDS)).toBe(false);
    }
  });
  it("does not block when the address cannot be read, so background work on the live site keeps notifying", () => {
    vi.stubEnv("DEV", false);
    serve(null);
    expect(previewOnLiveRecords(LIVE_RECORDS)).toBe(false);
  });
  it("leaves separate test copies to their own rule", () => {
    serve("https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app/");
    expect(previewOnLiveRecords({ SUPABASE_URL: "https://someothercopy.supabase.co" })).toBe(false);
    expect(previewOnLiveRecords({})).toBe(false);
  });
  it("texts, push alerts and emails all consult it", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/server/sms.server.ts", "src/server/push.server.ts", "src/server/fcm.server.ts", "src/lib/email-templates/send-email.ts", "src/lib/push.functions.ts"])
      expect(readFileSync(f, "utf8"), f).toContain("previewOnLiveRecords()");
  });
});
