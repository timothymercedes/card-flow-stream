import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidGoogleClientId, validGoogleClientId } from "@/lib/googleClientId";

const IOS_ID = "919835305159-ugl3csa132btqc1gls82vo4576tmsr43.apps.googleusercontent.com";
// Format-valid fixture only; not a real PullBid Live client.
const WEB_ID_FIXTURE = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";

describe("Google client ID validation", () => {
  it("accepts real-format Google OAuth client IDs", () => {
    expect(isValidGoogleClientId(IOS_ID)).toBe(true);
    expect(isValidGoogleClientId(WEB_ID_FIXTURE)).toBe(true);
    expect(validGoogleClientId(`  ${IOS_ID}  `)).toBe(IOS_ID);
  });

  it("rejects placeholders, empty values and look-alikes", () => {
    for (const bad of [
      "GOOGLE_WEB_CLIENT_ID",
      "GOOGLE_IOS_CLIENT_ID",
      "VITE_GOOGLE_WEB_CLIENT_ID",
      "",
      "   ",
      undefined,
      null,
      123,
      "your-client-id.apps.googleusercontent.com",
      "919835305159-xxxxxxxx",
      "com.googleusercontent.apps.919835305159-ugl3csa132btqc1gls82vo4576tmsr43",
      `https://${IOS_ID}`,
      `${IOS_ID}.evil.com`,
      "919835305159-ugl3 csa132btqc1gls82vo4576tmsr43.apps.googleusercontent.com",
    ]) {
      expect(isValidGoogleClientId(bad), String(bad)).toBe(false);
      expect(validGoogleClientId(bad)).toBeUndefined();
    }
  });
});

const initialize = vi.fn(async (_options: unknown) => {});
const login = vi.fn(async (_options: unknown) => ({ result: { idToken: "a.e30.c", accessToken: { token: "t" } } }));
const browserOpen = vi.fn(async (_options: { url: string }) => {});
const signInWithIdToken = vi.fn(async (_args: unknown) => ({ error: null }));
const runtimeConfig = vi.fn();
const locationAssign = vi.fn((_url: string) => {});
let platform: "ios" | "android" = "ios";

vi.mock("@capgo/capacitor-social-login", () => ({ SocialLogin: { initialize, login } }));
vi.mock("@capacitor/browser", () => ({ Browser: { open: browserOpen } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithIdToken, getUser: vi.fn() } } }));
vi.mock("@/integrations/lovable", () => ({ lovable: { auth: { signInWithOAuth: vi.fn() } } }));
vi.mock("@/lib/authDiagnostics", () => ({ authDiagnostic: vi.fn() }));
let featuresInBuild = ["SocialLogin", "Browser"];
vi.mock("@/lib/capacitor", () => ({ isNative: () => true, nativePlatform: () => platform, nativePluginAvailable: (name: string) => featuresInBuild.includes(name), registeredNativePlugins: () => featuresInBuild }));
vi.mock("@/lib/nativeAuthConfig.functions", () => ({ getNativeAuthRuntimeConfig: () => runtimeConfig() }));

function config(web: string | undefined, ios: string | undefined) {
  return {
    googleWebClientId: web,
    googleIosClientId: ios,
    appleServicesId: "com.pullbidlive.signin",
    sourceKeys: { googleWebClientId: "GOOGLE_WEB_CLIENT_ID", googleIosClientId: "GOOGLE_IOS_CLIENT_ID", appleServicesId: "APPLE_SERVICES_ID" },
  };
}

describe("Google sign-in inside the phone app", () => {
  beforeEach(() => {
    vi.resetModules();
    initialize.mockClear();
    login.mockClear();
    browserOpen.mockClear();
    locationAssign.mockClear();
    login.mockImplementation(async () => ({ result: { idToken: "a.e30.c", accessToken: { token: "t" } } }));
    signInWithIdToken.mockClear();
    platform = "ios";
    featuresInBuild = ["SocialLogin", "Browser"];
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { origin: "https://pullbidlive.com", assign: locationAssign },
      localStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => store.delete(k) },
      sessionStorage: { setItem: vi.fn(), removeItem: vi.fn() },
    });
    vi.stubGlobal("navigator", { userAgent: "test" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never starts the native Google SDK with placeholder IDs and opens browser sign-in instead", async () => {
    runtimeConfig.mockResolvedValue(config("GOOGLE_WEB_CLIENT_ID", "GOOGLE_IOS_CLIENT_ID"));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");
    const { nativeAuthAvailable } = await import("@/lib/nativeAuth");

    const result = await beginSocialSignIn("google", "/");

    expect(nativeAuthAvailable("google")).toBe(false);
    expect(initialize).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
    expect(result.status).toBe("pending-redirect");
    expect(browserOpen).toHaveBeenCalledTimes(1);
    const url = new URL(browserOpen.mock.calls[0]![0].url);
    expect(url.pathname).toBe("/~oauth/initiate");
    expect(url.searchParams.get("provider")).toBe("google");
  });

  it("falls back to browser sign-in on iPhone when only one Google ID is valid", async () => {
    runtimeConfig.mockResolvedValue(config("GOOGLE_WEB_CLIENT_ID", IOS_ID));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("google", "/");

    expect(initialize).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
    expect(result.status).toBe("pending-redirect");
    expect(browserOpen).toHaveBeenCalledTimes(1);
  });

  it("falls back to browser sign-in when the Google IDs are missing", async () => {
    runtimeConfig.mockResolvedValue(config(undefined, undefined));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    await beginSocialSignIn("google", "/");

    expect(login).not.toHaveBeenCalled();
    expect(browserOpen).toHaveBeenCalledTimes(1);
  });

  it("uses the native Google sheet when both IDs are valid", async () => {
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, IOS_ID));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("google", "/");

    expect(result.status).toBe("completed");
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(initialize.mock.calls[0]![0]).toMatchObject({ google: { webClientId: WEB_ID_FIXTURE, iOSClientId: IOS_ID } });
    expect(login).toHaveBeenCalledTimes(1);
    expect(browserOpen).not.toHaveBeenCalled();
  });

  it("keeps Apple on the native sheet on iPhone and gives Google no invalid configuration", async () => {
    runtimeConfig.mockResolvedValue(config("GOOGLE_WEB_CLIENT_ID", "GOOGLE_IOS_CLIENT_ID"));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("apple", "/");

    expect(result.status).toBe("completed");
    expect(login).toHaveBeenCalledTimes(1);
    expect((initialize.mock.calls[0]![0] as { google?: unknown }).google).toBeUndefined();
    expect(browserOpen).not.toHaveBeenCalled();
  });

  it("continues in the phone browser when this app build lacks the sign-in feature, instead of failing", async () => {
    platform = "android";
    featuresInBuild = ["Browser"];
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, undefined));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("google", "/orders");

    expect(initialize).not.toHaveBeenCalled();
    expect(login).not.toHaveBeenCalled();
    expect(result.status).toBe("pending-redirect");
    const url = new URL(browserOpen.mock.calls[0]![0].url);
    const back = new URL(url.searchParams.get("redirect_uri")!);
    expect(back.origin + back.pathname).toBe("https://pullbidlive.com/auth/callback");
    expect(back.searchParams.get("k")).toBeTruthy();
    // The private half of the key and the destination stay on the phone.
    expect(url.toString()).not.toContain("orders");
    const pending = JSON.parse(window.localStorage.getItem("pullbidlive.nativeOAuthState")!);
    expect(pending).toMatchObject({ provider: "google", returnTo: "/orders", k: back.searchParams.get("k") });
    expect(pending.privateJwk.d).toBeTruthy();
  });

  it("hands the address to the phone's own browser when the in-app browser feature is missing too", async () => {
    platform = "android";
    featuresInBuild = [];
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, undefined));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    await beginSocialSignIn("google", "/");

    expect(browserOpen).not.toHaveBeenCalled();
    expect(locationAssign).toHaveBeenCalledTimes(1);
    expect(new URL(locationAssign.mock.calls[0]![0]).pathname).toBe("/~oauth/initiate");
  });

  it("uses the Google sheet on Android with only the web ID and never hands Apple to it", async () => {
    platform = "android";
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, undefined));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("google", "/");

    expect(result.status).toBe("completed");
    expect((initialize.mock.calls[0]![0] as { apple?: unknown }).apple).toBeUndefined();
    expect(browserOpen).not.toHaveBeenCalled();
  });

  it("runs Apple in the browser on Android", async () => {
    platform = "android";
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, undefined));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    const result = await beginSocialSignIn("apple", "/");

    expect(login).not.toHaveBeenCalled();
    expect(result.status).toBe("pending-redirect");
    expect(new URL(browserOpen.mock.calls[0]![0].url).searchParams.get("provider")).toBe("apple");
  });

  it("continues in the browser on Android when the Google sheet fails, but stops when the person cancels", async () => {
    platform = "android";
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, undefined));
    login.mockRejectedValueOnce(new Error("[28444] Developer console is not set up correctly"));
    const first = await (await import("@/lib/socialAuthFlow")).beginSocialSignIn("google", "/");
    expect(first.status).toBe("pending-redirect");
    expect(browserOpen).toHaveBeenCalledTimes(1);

    login.mockRejectedValueOnce(new Error("User cancelled the sign-in"));
    const second = await (await import("@/lib/socialAuthFlow")).beginSocialSignIn("google", "/");
    expect(second.status).toBe("cancelled");
    expect(browserOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps the iPhone sheet-only rule when the sheet reports an ordinary failure", async () => {
    runtimeConfig.mockResolvedValue(config(WEB_ID_FIXTURE, IOS_ID));
    login.mockRejectedValueOnce(new Error("The operation couldn't be completed"));
    const { beginSocialSignIn } = await import("@/lib/socialAuthFlow");

    await expect(beginSocialSignIn("google", "/")).rejects.toThrow("couldn't be completed");
    expect(browserOpen).not.toHaveBeenCalled();
  });
});
