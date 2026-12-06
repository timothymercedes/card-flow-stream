// An iPhone can only receive notifications when Apple's device token travels
// from the generated app, through the server exchange, into the saved device
// row. These checks cover each link that can be exercised without a phone.
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync as makeKeys } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isApnsDeviceToken, nativePushEndpoint, resolveNativePushToken } from "@/lib/nativePushToken";

const root = process.cwd();
const patchScript = join(root, "scripts", "patch-ios-push.mjs");
const sceneScript = join(root, "scripts", "verify-ios-scene.mjs");
const template = join(root, "node_modules", "@capacitor", "cli", "assets", "ios-spm-template.tar.gz");
const APNS = "A1B2C3D4".repeat(8);
const made: string[] = [];

function freshProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "ios-push-"));
  made.push(dir);
  execFileSync("tar", ["-xzf", template, "-C", dir]);
  return dir;
}

function run(script: string, args: string[]) {
  const r = spawnSync("node", [script, ...args], { encoding: "utf8" });
  return { code: r.status, output: `${r.stdout}${r.stderr}` };
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

describe("iPhone app forwards the push token", () => {
  it("refuses the project Capacitor generates, which drops the token", () => {
    const result = run(patchScript, [freshProject(), "--check"]);
    expect(result.code).toBe(1);
    expect(result.output).toContain("does not forward the push device token");
  });

  it("adds both callbacks once and keeps the scene lifecycle intact", () => {
    const dir = freshProject();
    const file = join(dir, "App", "App", "AppDelegate.swift");
    expect(run(patchScript, [dir]).code).toBe(0);
    const once = readFileSync(file, "utf8");
    expect(once).toContain("post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)");
    expect(once).toContain("post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)");
    expect(once).toContain("config.delegateClass = SceneDelegate.self");
    expect(once.split("{").length).toBe(once.split("}").length);
    expect(once.trimEnd().endsWith("}")).toBe(true);

    expect(run(patchScript, [dir]).code).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(once);
    expect(run(patchScript, [dir, "--check"]).code).toBe(0);
    expect(run(sceneScript, [dir, root]).code).toBe(0);
  });

  it("fails when the token callback posts nothing to Capacitor", () => {
    const dir = freshProject();
    const file = join(dir, "App", "App", "AppDelegate.swift");
    const source = readFileSync(file, "utf8");
    const end = source.lastIndexOf("}");
    writeFileSync(
      file,
      `${source.slice(0, end)}    func application(_ a: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken t: Data) {\n    }\n}\n`,
    );
    expect(run(patchScript, [dir]).code).toBe(1);
  });

  it("patches after the project is generated and rechecks before the archive", () => {
    const recipe = readFileSync(join(root, "codemagic.yaml"), "utf8");
    const ios = recipe.slice(recipe.indexOf("ios-testflight:"), recipe.indexOf("android-internal:"));
    const sync = ios.indexOf("bunx cap sync ios");
    const patch = ios.indexOf("node scripts/patch-ios-push.mjs ios\n");
    const recheck = ios.indexOf("node scripts/patch-ios-push.mjs ios --check");
    const archive = ios.indexOf("xcode-project build-ipa");
    expect(sync).toBeGreaterThan(-1);
    expect(patch).toBeGreaterThan(sync);
    expect(recheck).toBeGreaterThan(patch);
    expect(archive).toBeGreaterThan(recheck);
  });
});

describe("push token the app saves", () => {
  it("recognises Apple device tokens only", () => {
    expect(isApnsDeviceToken(APNS)).toBe(true);
    expect(isApnsDeviceToken(APNS.toLowerCase())).toBe(true);
    expect(isApnsDeviceToken("fGc1:APA91b-firebase_token")).toBe(false);
    expect(isApnsDeviceToken(APNS.slice(0, 40))).toBe(false);
    expect(isApnsDeviceToken(`${APNS}/../x`)).toBe(false);
  });

  it("exchanges an iPhone token and saves the exchanged one", async () => {
    const exchange = vi.fn(async () => ({ ok: true as const, token: "fcm-token-1" }));
    const token = await resolveNativePushToken("ios", APNS, exchange);
    expect(exchange).toHaveBeenCalledWith(APNS.toLowerCase());
    expect(nativePushEndpoint("ios", token)).toBe("ios://fcm-token-1");
  });

  it("does not save an iPhone whose token could not be exchanged", async () => {
    const exchange = async () => ({ ok: false as const, reason: "The push service refused this iPhone" });
    await expect(resolveNativePushToken("ios", APNS, exchange)).rejects.toThrow("refused this iPhone");
  });

  it("leaves Android tokens alone", async () => {
    const exchange = vi.fn(async () => ({ ok: true as const, token: "never" }));
    expect(await resolveNativePushToken("android", "fGc1:APA91b-firebase_token", exchange)).toBe("fGc1:APA91b-firebase_token");
    expect(exchange).not.toHaveBeenCalled();
    await expect(resolveNativePushToken("android", "  ", exchange)).rejects.toThrow("empty push token");
  });

  it("passes the iPhone token through the exchange before the device row is written", () => {
    const source = readFileSync(join(root, "src", "lib", "push.ts"), "utf8");
    const exchange = source.indexOf("registerIosPushToken({ data: { apnsToken } })");
    const insert = source.indexOf('from("push_subscriptions").insert', exchange);
    expect(exchange).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(exchange);
    const fn = readFileSync(join(root, "src", "lib", "push.functions.ts"), "utf8");
    const declared = fn.slice(fn.indexOf("export const registerIosPushToken"));
    expect(declared).toContain(".middleware([requireSupabaseAuth])");
    expect(declared).toContain("z.string().regex(APNS_TOKEN_PATTERN)");
  });
});

describe("server exchange of an iPhone token", () => {
  function serviceAccount() {
    const { privateKey } = makeKeys("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    return JSON.stringify({ client_email: "push@example.test", private_key: privateKey, project_id: "test-project" });
  }

  async function load(importResponse: () => Response) {
    vi.resetModules();
    vi.stubEnv("FCM_SERVICE_ACCOUNT", serviceAccount());
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "access-1", expires_in: 3600 }), { status: 200 });
      }
      return importResponse();
    });
    const { exchangeApnsToken } = await import("@/server/fcm.server");
    return { exchangeApnsToken, calls };
  }

  it("asks Firebase for this app's production token and returns it", async () => {
    const { exchangeApnsToken, calls } = await load(
      () => new Response(JSON.stringify({ results: [{ apns_token: APNS, status: "OK", registration_token: "fcm-token-9" }] }), { status: 200 }),
    );
    expect(await exchangeApnsToken(APNS.toLowerCase())).toEqual({ ok: true, token: "fcm-token-9" });
    const call = calls.find((c) => c.url === "https://iid.googleapis.com/iid/v1:batchImport");
    expect(call).toBeDefined();
    const headers = call!.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer access-1");
    expect(headers["access_token_auth"]).toBe("true");
    expect(JSON.parse(String(call!.init.body))).toEqual({
      application: "com.pullbidlive.app",
      sandbox: false,
      apns_tokens: [APNS.toLowerCase()],
    });
  });

  it("reports a refusal instead of inventing a token", async () => {
    const refused = await load(() => new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401 }));
    expect((await refused.exchangeApnsToken(APNS)).ok).toBe(false);
    const rejected = await load(
      () => new Response(JSON.stringify({ results: [{ apns_token: APNS, status: "INVALID_ARGUMENT" }] }), { status: 200 }),
    );
    expect((await rejected.exchangeApnsToken(APNS)).ok).toBe(false);
  });

  it("refuses when the server has no push credentials", async () => {
    vi.resetModules();
    vi.stubEnv("FCM_SERVICE_ACCOUNT", "");
    const { exchangeApnsToken } = await import("@/server/fcm.server");
    expect((await exchangeApnsToken(APNS)).ok).toBe(false);
  });
});
