import { describe, expect, it } from "vitest";
import { NATIVE_OAUTH_TTL_MS, appReturnLink, browserPlatform, browserReturnAddress, createReturnKey, readPendingNativeOAuth, resolveNativeReturn, sealTokens, type PendingNativeOAuth } from "@/lib/nativeOAuthReturn";
import { deviceKind, passkeyUnavailableMessage, passkeyWording } from "@/lib/passkeyWording";

const tokens = { access_token: "access-abc", refresh_token: "refresh-xyz" };

async function pendingRequest(ts = Date.now()): Promise<PendingNativeOAuth> {
  const { k, privateJwk } = await createReturnKey();
  return { provider: "google", returnTo: "/orders", ts, k, privateJwk };
}

describe("browser sign-in handed back to the phone app", () => {
  it("signs in the app that asked, using the sealed session", async () => {
    const pending = await pendingRequest();
    const sealed = await sealTokens(pending.k, tokens);
    expect(JSON.stringify(sealed)).not.toContain("access-abc");

    const outcome = await resolveNativeReturn(new URLSearchParams(sealed), pending);

    expect(outcome).toEqual({ status: "signed-in", tokens, returnTo: "/orders" });
  });

  it("ignores a session sealed for a different app request", async () => {
    const pending = await pendingRequest();
    const other = await pendingRequest();
    const sealed = await sealTokens(other.k, tokens);

    expect(await resolveNativeReturn(new URLSearchParams(sealed), pending)).toEqual({ status: "ignored", reason: "unreadable" });
  });

  it("ignores every return when the app has no pending sign-in, so a crafted link cannot sign anyone in", async () => {
    const pending = await pendingRequest();
    const sealed = await sealTokens(pending.k, tokens);

    expect(await resolveNativeReturn(new URLSearchParams(sealed), null)).toEqual({ status: "ignored", reason: "no-pending-request" });
    expect(await resolveNativeReturn(new URLSearchParams({ ...tokens, k: pending.k }), null)).toEqual({ status: "ignored", reason: "no-pending-request" });
  });

  it("accepts an unsealed return only when it carries this request's key", async () => {
    const pending = await pendingRequest();

    expect(await resolveNativeReturn(new URLSearchParams({ ...tokens, k: pending.k }), pending)).toMatchObject({ status: "signed-in", returnTo: "/orders" });
    expect(await resolveNativeReturn(new URLSearchParams({ ...tokens, k: "someone-else" }), pending)).toEqual({ status: "ignored", reason: "wrong-request" });
    expect(await resolveNativeReturn(new URLSearchParams(tokens), pending)).toEqual({ status: "ignored", reason: "wrong-request" });
  });

  it("reports a provider error without signing in", async () => {
    const pending = await pendingRequest();
    expect(await resolveNativeReturn(new URLSearchParams({ error: "access_denied" }), pending)).toEqual({ status: "failed", message: "access_denied", returnTo: "/orders" });
  });

  it("forgets a pending sign-in after ten minutes", async () => {
    const pending = await pendingRequest(1_000_000);
    const storage = { getItem: () => JSON.stringify(pending) };
    expect(readPendingNativeOAuth(storage, 1_000_000 + NATIVE_OAUTH_TTL_MS)?.k).toBe(pending.k);
    expect(readPendingNativeOAuth(storage, 1_000_000 + NATIVE_OAUTH_TTL_MS + 1)).toBeNull();
    expect(readPendingNativeOAuth({ getItem: () => "not json" })).toBeNull();
  });

  it("returns to the app's own website address and reopens only our Android app", () => {
    expect(browserReturnAddress("https://pullbidlive.com", "KEY")).toBe("https://pullbidlive.com/auth/callback?k=KEY");
    expect(appReturnLink("android", { p: "x" })).toBe("intent://auth/callback?p=x#Intent;scheme=pullbidlive;package=com.pullbidlive.app;end");
    expect(appReturnLink("ios", { p: "x" })).toBe("pullbidlive://auth/callback?p=x");
    expect(browserPlatform("Mozilla/5.0 (Linux; Android 14; BLU VIEW PRO 5G)")).toBe("android");
    expect(browserPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("ios");
  });
});

describe("passkey wording matches the device", () => {
  it("never says Face ID on Android", () => {
    const android = passkeyWording(deviceKind("Mozilla/5.0 (Linux; Android 14)", "android"));
    expect(android.signIn).toBe("Sign in with fingerprint / Passkey");
    expect(`${android.signIn} ${android.title} ${android.explain}`).not.toMatch(/Face ID|Touch ID|Windows Hello/);
  });
  it("keeps Face ID on iPhone and iPad", () => {
    expect(passkeyWording(deviceKind("x", "ios")).signIn).toBe("Sign in with Face ID / Passkey");
    expect(deviceKind("Mozilla/5.0 (Macintosh; Intel Mac OS X)", "web", 5)).toBe("ios");
  });
  it("uses neutral wording on computers", () => {
    expect(passkeyWording(deviceKind("Mozilla/5.0 (Windows NT 10.0)")).explain).toContain("Windows Hello");
    expect(passkeyWording("other").signIn).toBe("Sign in with a passkey");
  });
  it("explains a missing passkey feature in the Android app", () => {
    expect(passkeyUnavailableMessage("android", true)).toContain("Update the app");
    expect(passkeyUnavailableMessage("android", false)).toBe("Passkeys aren't supported in this browser");
  });
});

describe("files inside the phone app", () => {
  it("recognises files made in the page and keeps file names safe", async () => {
    const { isInPageFile, safeFileName } = await import("@/lib/nativeFiles");
    expect(isInPageFile("blob:https://pullbidlive.com/abc")).toBe(true);
    expect(isInPageFile("data:text/csv;base64,AA==")).toBe(true);
    expect(isInPageFile("https://pullbidlive.com/file.pdf")).toBe(false);
    expect(safeFileName("../../etc/pass wd?.pdf")).toBe("_.._etc_pass wd_.pdf");
    expect(safeFileName("")).toBe("PullBidLive-file");
  });
});
