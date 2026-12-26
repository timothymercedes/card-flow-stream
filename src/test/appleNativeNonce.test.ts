import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const initialize = vi.fn(async (_options: unknown) => {});
const login = vi.fn(async (_options: { provider: string; options: { nonce: string } }) => ({ result: { idToken: "a.e30.c", accessToken: { token: "t" } } }));
const signInWithIdToken = vi.fn(async (_args: { provider: string; nonce?: string }) => ({ error: null }));
let platform: "ios" | "android" = "ios";

vi.mock("@capgo/capacitor-social-login", () => ({ SocialLogin: { initialize, login } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithIdToken } } }));
vi.mock("@/lib/authDiagnostics", () => ({ authDiagnostic: vi.fn() }));
vi.mock("@/lib/capacitor", () => ({ isNative: () => true, nativePlatform: () => platform, nativePluginAvailable: () => true, registeredNativePlugins: () => ["SocialLogin"] }));
vi.mock("@/lib/nativeAuthConfig.functions", () => ({
  getNativeAuthRuntimeConfig: async () => ({
    googleWebClientId: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com",
    googleIosClientId: "919835305159-ugl3csa132btqc1gls82vo4576tmsr43.apps.googleusercontent.com",
    appleServicesId: "com.pullbidlive.signin",
    sourceKeys: { googleWebClientId: "GOOGLE_WEB_CLIENT_ID", googleIosClientId: "GOOGLE_IOS_CLIENT_ID", appleServicesId: "APPLE_SERVICES_ID" },
  }),
}));

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

describe("native sign-in nonce", () => {
  beforeEach(() => { vi.resetModules(); login.mockClear(); signInWithIdToken.mockClear(); platform = "ios"; });
  afterEach(() => { vi.unstubAllGlobals(); });

  for (const provider of ["apple", "google"] as const) {
    it(`${provider}: the sheet gets the hashed nonce and the sign-in service gets the matching raw nonce`, async () => {
      const { nativeSignIn } = await import("@/lib/nativeAuth");
      expect(await nativeSignIn(provider)).toBe(true);
      const hashed = login.mock.calls[0]![0].options.nonce;
      const sent = signInWithIdToken.mock.calls[0]![0];
      expect(sent.provider).toBe(provider);
      expect(typeof sent.nonce).toBe("string");
      expect(sent.nonce).not.toBe(hashed);
      expect(sha256(sent.nonce!)).toBe(hashed);
    });
  }

  it("apple on Android never opens the built-in sheet; it runs in the browser instead", async () => {
    platform = "android";
    const { nativeSignIn } = await import("@/lib/nativeAuth");
    expect(await nativeSignIn("apple")).toBe(false);
    expect(login).not.toHaveBeenCalled();
    expect(signInWithIdToken).not.toHaveBeenCalled();
  });
});
