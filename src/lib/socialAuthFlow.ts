import { lovable } from "@/integrations/lovable";
import { authDiagnostic } from "@/lib/authDiagnostics";
import { isNative, nativePlatform, nativePluginAvailable } from "@/lib/capacitor";
import { NATIVE_OAUTH_STATE_KEY, browserReturnAddress, createReturnKey, type PendingNativeOAuth } from "@/lib/nativeOAuthReturn";
import { loadNativeAuthRuntimeConfig, nativeAuthAvailable } from "@/lib/nativeAuth";
import { OAUTH_RETURN_KEY, safeAuthReturnTo } from "@/lib/authFlow";
import { supabase } from "@/integrations/supabase/client";

type SocialProvider = "google" | "apple";

function safeReturnTo(raw: string): string {
  return safeAuthReturnTo(raw, window.location.origin);
}

/** The app's own website address; sign-in may only return there. */
const APP_ORIGINS = new Set(["https://pullbidlive.com", "https://www.pullbidlive.com"]);

/**
 * Sign in through the phone's browser and come back to the app. Used for every provider the app has no built-in
 * sheet for (Apple on Android), and whenever the built-in sheet is missing from this app build or cannot start.
 */
async function openBrowserSignIn(provider: SocialProvider, returnTo: string) {
  const origin = APP_ORIGINS.has(window.location.origin) ? window.location.origin : "https://pullbidlive.com";
  const { k, privateJwk } = await createReturnKey();
  const pending: PendingNativeOAuth = { provider, returnTo, ts: Date.now(), k, privateJwk };
  window.localStorage.setItem(NATIVE_OAUTH_STATE_KEY, JSON.stringify(pending));
  const url = new URL("/~oauth/initiate", origin);
  url.searchParams.set("provider", provider);
  url.searchParams.set("redirect_uri", browserReturnAddress(origin, k));
  url.searchParams.set("state", crypto.randomUUID?.() ?? String(Date.now()));
  const viaBrowserPlugin = nativePluginAvailable("Browser");
  authDiagnostic("auth-oauth", "opening browser sign-in", { provider, viaBrowserPlugin });
  if (viaBrowserPlugin) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url: url.toString(), presentationStyle: "fullscreen", toolbarColor: "#0a0a0a" });
  } else {
    // Without the in-app browser feature the app shell hands outside addresses to the phone's own browser.
    window.location.assign(url.toString());
  }
  return { status: "pending-redirect" as const, returnTo };
}

/** A failure that means the built-in sheet cannot work in this app build, as opposed to the person backing out. */
function sheetUnusable(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === "UNIMPLEMENTED" || (typeof e?.message === "string" && /not implemented|not available|unimplemented/i.test(e.message));
}

export async function beginSocialSignIn(provider: SocialProvider, returnTo: string) {
  const isNativeShell = isNative();
  const normalizedReturnTo = safeReturnTo(returnTo);
  const webRedirectUri = window.location.origin;
  authDiagnostic("auth-oauth", "start", {
    provider,
    isNativeShell,
    webRedirectUri,
    returnTo: normalizedReturnTo,
    ua: navigator.userAgent,
  });

  if (isNativeShell) {
    await loadNativeAuthRuntimeConfig();
    // The built-in account sheet is used only when this provider is set up for this phone AND this app build
    // really contains the sign-in feature. Asking a build that lacks it is what produced
    // "SocialLogin plugin is not implemented on android".
    const configured = nativeAuthAvailable(provider);
    const inBuild = nativePluginAvailable("SocialLogin");
    if (configured && inBuild) {
      try {
        const { nativeSignIn } = await import("@/lib/nativeAuth");
        if (await nativeSignIn(provider)) {
          authDiagnostic("auth-oauth", "native sign-in completed", { provider, returnTo: normalizedReturnTo });
          return { status: "completed" as const, returnTo: normalizedReturnTo };
        }
      } catch (e: any) {
        if (e?.message && /cancel/i.test(e.message)) return { status: "cancelled" as const, returnTo: normalizedReturnTo };
        // iPhone keeps its sheet-only rule (no browser chrome inside the app). Android, and any build whose
        // sheet cannot start at all, continues in the browser so the person can still sign in.
        if (nativePlatform() === "ios" && !sheetUnusable(e)) {
          authDiagnostic("auth-oauth", "native sign-in failed (no browser fallback)", { provider, error: e?.message }, "error");
          throw e instanceof Error ? e : new Error("Native sign-in failed");
        }
        authDiagnostic("auth-oauth", "native sign-in failed, continuing in the browser", { provider, error: e?.message }, "warn");
      }
    } else {
      authDiagnostic("auth-oauth", "built-in sheet not used", { provider, configured, inBuild });
    }
    return openBrowserSignIn(provider, normalizedReturnTo);
  }


  window.sessionStorage.setItem(OAUTH_RETURN_KEY, normalizedReturnTo);
  const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: webRedirectUri });
  authDiagnostic("auth-oauth", "web broker result", {
    provider,
    redirected: (result as any)?.redirected,
    error: (result as any)?.error?.message,
  });
  if (result.error) {
    window.sessionStorage.removeItem(OAUTH_RETURN_KEY);
    throw result.error;
  }
  if (!result.redirected) {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new Error("Sign-in did not complete. Please try again.");
    window.sessionStorage.removeItem(OAUTH_RETURN_KEY);
  }
  return { status: result.redirected ? "pending-redirect" as const : "completed" as const, returnTo: normalizedReturnTo };
}
