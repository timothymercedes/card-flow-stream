import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireCronSecret } from "./cron-auth.server";

const KEYS = ["LOVABLE_CRON_SECRET", "LOVABLE_CRON_SECRET_PREVIOUS", "CRON_SECRET"] as const;
const saved: Record<string, string | undefined> = {};
const MANAGED = "managed-current-fixture";
const PREVIOUS = "managed-previous-fixture";
const LEGACY = "legacy-fixture";

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) {
    const v = values[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
const req = (headers: Record<string, string> = {}) =>
  new Request("https://example.invalid/api/public/hooks/x", { method: "POST", headers });
const status = (headers: Record<string, string> = {}) => requireCronSecret(req(headers))?.status ?? 200;

beforeEach(() => { for (const k of KEYS) saved[k] = process.env[k]; });
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  vi.restoreAllMocks();
});

describe("scheduled-job authentication", () => {
  it("accepts the managed scheduler Bearer credential, current and previous", () => {
    setEnv({ LOVABLE_CRON_SECRET: MANAGED, LOVABLE_CRON_SECRET_PREVIOUS: PREVIOUS, CRON_SECRET: LEGACY });
    expect(status({ authorization: `Bearer ${MANAGED}` })).toBe(200);
    expect(status({ authorization: `Bearer ${PREVIOUS}` })).toBe(200);
  });

  it("accepts the legacy x-cron-secret header", () => {
    setEnv({ LOVABLE_CRON_SECRET: MANAGED, CRON_SECRET: LEGACY });
    expect(status({ "x-cron-secret": LEGACY })).toBe(200);
  });

  it("refuses missing, wrong, malformed and retired credentials", () => {
    setEnv({ LOVABLE_CRON_SECRET: MANAGED, CRON_SECRET: LEGACY });
    expect(status()).toBe(401);
    expect(status({ authorization: "Bearer wrong" })).toBe(401);
    expect(status({ authorization: `Bearer ${PREVIOUS}` })).toBe(401); // rotation finished
    expect(status({ authorization: `Basic ${MANAGED}` })).toBe(401);
    expect(status({ authorization: MANAGED })).toBe(401);
    expect(status({ authorization: `Bearer ${MANAGED} extra` })).toBe(401);
    expect(status({ authorization: "Bearer " })).toBe(401);
    expect(status({ "x-cron-secret": "wrong" })).toBe(401);
    expect(status({ authorization: "Bearer wrong", "x-cron-secret": "wrong" })).toBe(401);
  });

  it("works with only the managed secret configured", () => {
    setEnv({ LOVABLE_CRON_SECRET: MANAGED });
    expect(status({ authorization: `Bearer ${MANAGED}` })).toBe(200);
    expect(status({ "x-cron-secret": LEGACY })).toBe(401);
    expect(status({ authorization: "Bearer undefined" })).toBe(401);
    expect(status()).toBe(401);
  });

  it("works with only the legacy secret configured", () => {
    setEnv({ CRON_SECRET: LEGACY });
    expect(status({ "x-cron-secret": LEGACY })).toBe(200);
    expect(status({ authorization: `Bearer ${MANAGED}` })).toBe(401);
    expect(status()).toBe(401);
  });

  it("ignores a previous secret left behind without a current one", () => {
    setEnv({ LOVABLE_CRON_SECRET_PREVIOUS: PREVIOUS });
    expect(status({ authorization: `Bearer ${PREVIOUS}` })).toBe(500);
  });

  it("fails closed when nothing, or only blank values, are configured", () => {
    setEnv({});
    expect(status({ authorization: `Bearer ${MANAGED}` })).toBe(500);
    setEnv({ LOVABLE_CRON_SECRET: "", CRON_SECRET: "" });
    expect(status({ authorization: "Bearer " })).toBe(500);
    expect(status({ "x-cron-secret": "" })).toBe(500);
  });

  it("never logs or echoes a credential", async () => {
    setEnv({ LOVABLE_CRON_SECRET: MANAGED, CRON_SECRET: LEGACY });
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const refused = requireCronSecret(req({ authorization: "Bearer attacker-supplied", "x-cron-secret": "attacker-header" }));
    requireCronSecret(req({ authorization: `Bearer ${MANAGED}` }));
    const body = await refused!.text();
    expect(body).toBe('{"error":"unauthorized"}');
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});
