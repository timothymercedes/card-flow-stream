/**
 * Capacitor bootstrap — runs only on real iOS/Android shells.
 *
 * In the browser (web + PWA) every call short-circuits via `isNative()`
 * so this file is safe to import unconditionally from client code.
 * All Capacitor plugins are dynamically imported so they tree-shake out
 * of the web bundle.
 */

import { authDiagnostic } from "@/lib/authDiagnostics";
import { NATIVE_BACK_EVENT } from '@/lib/backNavigation';

let cachedNative: boolean | null = null;

export function isNative(): boolean {
  if (cachedNative !== null) return cachedNative;
  if (typeof window === "undefined") return (cachedNative = false);
  // Capacitor injects a global; check without importing the package on web.
  const cap = (window as any).Capacitor;
  cachedNative = !!cap?.isNativePlatform?.();
  return cachedNative;
}

export function nativePlatform(): "ios" | "android" | "web" {
  if (typeof window === "undefined") return "web";
  const cap = (window as any).Capacitor;
  const p = cap?.getPlatform?.();
  return p === "ios" || p === "android" ? p : "web";
}

/** Names of the phone features this app build really registered (empty on the website). */
export function registeredNativePlugins(): string[] {
  if (typeof window === "undefined") return [];
  const headers = (window as any).Capacitor?.PluginHeaders;
  return Array.isArray(headers) ? headers.map((h: { name?: unknown }) => String(h?.name ?? "")).filter(Boolean) : [];
}

/**
 * True when this app build contains the named phone feature. Calling a feature the build does not contain fails
 * with "plugin is not implemented", so callers check first and take the path that works instead.
 */
export function nativePluginAvailable(name: string): boolean {
  if (!isNative()) return false;
  const cap = (window as any).Capacitor;
  try {
    if (typeof cap?.isPluginAvailable === "function" && cap.isPluginAvailable(name)) return true;
  } catch { /* fall through to the registered list */ }
  return registeredNativePlugins().includes(name);
}

const APP_LINK_HOSTS = new Set([
  "pullbidlive.com",
  "www.pullbidlive.com",
  "card-flow-stream.lovable.app",
]);

function paramsFromCallback(url: URL) {
  const params = new URLSearchParams(url.search);
  if (url.hash) {
    const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
    new URLSearchParams(hash).forEach((value, key) => params.set(key, value));
  }
  return params;
}

/**
 * Finish a browser sign-in that was handed back to the app. Only a return that matches this app's own pending
 * request is accepted (see nativeOAuthReturn.ts); anything else is ignored and nobody is signed in.
 */
export async function completeOAuthCallback(url: URL, fallbackPath: string): Promise<string | null> {
  const params = paramsFromCallback(url);
  const { NATIVE_OAUTH_STATE_KEY, readPendingNativeOAuth, resolveNativeReturn } = await import("@/lib/nativeOAuthReturn");
  const outcome = await resolveNativeReturn(params, readPendingNativeOAuth(window.localStorage));
  authDiagnostic("auth-deeplink", "OAuth callback parsed", {
    path: fallbackPath,
    outcome: outcome.status,
    reason: outcome.status === "ignored" ? outcome.reason : undefined,
    sealed: params.has("p"),
  });
  // A return that is not this app's own pending request changes nothing and moves nowhere. The phone replays the
  // link that launched the app on later page loads, so navigating here would bounce a signed-in member around.
  if (outcome.status === "ignored") return null;
  window.localStorage.removeItem(NATIVE_OAUTH_STATE_KEY);
  if (outcome.status === "failed") {
    authDiagnostic("auth-deeplink", "provider reported an error", { error: outcome.message }, "warn");
    return "/auth";
  }
  const { supabase } = await import("@/integrations/supabase/client");
  const { error } = await supabase.auth.setSession(outcome.tokens);
  if (error) {
    authDiagnostic("auth-deeplink", "setSession failed", { error: error.message }, "error");
    return "/auth";
  }
  authDiagnostic("auth-deeplink", "authentication completion confirmed", { returnTo: outcome.returnTo });
  return outcome.returnTo;
}

async function routeNativeUrl(rawUrl?: string | null) {
  authDiagnostic("auth-deeplink", "appUrlOpen received", { url: rawUrl });
  if (!rawUrl || typeof window === "undefined") return;
  try {
    const url = new URL(rawUrl);
    const isAppLink = url.protocol === "https:" && APP_LINK_HOSTS.has(url.hostname);
    const isCustomScheme = url.protocol === "pullbidlive:" || url.protocol === "com.pullbidlive.app:";
    authDiagnostic("auth-deeplink", "parsed", { host: url.hostname, path: url.pathname, hasHash: !!url.hash, isAppLink, isCustomScheme });
    if (!isAppLink && !isCustomScheme) {
      authDiagnostic("auth-deeplink", "URL not recognized as app/custom link — ignoring", undefined, "warn");
      return;
    }

    const target = isCustomScheme
      ? `${url.hostname ? `/${url.hostname}` : ""}${url.pathname || ""}${url.search}${url.hash}`
      : `${url.pathname}${url.search}${url.hash}`;
    const callbackPath = isCustomScheme ? `${url.hostname ? `/${url.hostname}` : ""}${url.pathname || ""}` : url.pathname;
    const completed = callbackPath.startsWith("/auth/callback") ? await completeOAuthCallback(url, callbackPath) : undefined;
    if (completed === null) {
      import("@capacitor/browser").then(({ Browser }) => Browser.close().catch(() => undefined)).catch(() => undefined);
      return;
    }
    let next = completed ?? (target && target !== "" ? target : "/");
    // Only same-app paths may be opened; "//host" or "/\\host" would leave the app.
    const resolved = new URL(next, window.location.origin);
    if (resolved.origin !== window.location.origin) {
      authDiagnostic("auth-deeplink", "refused off-app destination", undefined, "warn");
      return;
    }
    next = resolved.pathname + resolved.search + resolved.hash;
    authDiagnostic("auth-deeplink", "routing WebView", { next });
    import("@capacitor/browser")
      .then(({ Browser }) => Browser.close().catch(() => undefined))
      .catch(() => undefined);
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.location.href = next;
    }
  } catch (e) {
    console.warn("[capacitor] deep link parse failed", e);
  }
}

/**
 * Configure status bar, splash, keyboard, hardware back, and app lifecycle.
 * Idempotent — calling twice is a no-op.
 */
let initialized = false;
export async function initCapacitor(): Promise<void> {
  if (initialized || !isNative()) return;
  initialized = true;

  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: Style.Dark });
    if (nativePlatform() === "android") {
      await StatusBar.setBackgroundColor({ color: "#0a0a0a" });
    }
  } catch (e) {
    console.warn("[capacitor] status bar init failed", e);
  }

  try {
    const { SplashScreen } = await import("@capacitor/splash-screen");
    // Wait one frame so the React tree paints before hiding the splash —
    // avoids a flash of background between splash and first render.
    requestAnimationFrame(() => {
      void SplashScreen.hide({ fadeOutDuration: 200 });
    });
  } catch (e) {
    console.warn("[capacitor] splash hide failed", e);
  }

  try {
    const { Keyboard, KeyboardResize } = await import("@capacitor/keyboard");
    await Keyboard.setResizeMode({ mode: KeyboardResize.Native });
    await Keyboard.setScroll({ isDisabled: false });
    // Toggle a body class so we can pad bottom nav / lift composers above the keyboard.
    Keyboard.addListener("keyboardWillShow", () => {
      document.body.classList.add("kb-open");
    });
    Keyboard.addListener("keyboardWillHide", () => {
      document.body.classList.remove("kb-open");
    });
  } catch (e) {
    console.warn("[capacitor] keyboard init failed", e);
  }

  try {
    const { App } = await import("@capacitor/app");
    const launch = await App.getLaunchUrl();
    if (launch?.url) routeNativeUrl(launch.url);
    App.addListener("appUrlOpen", ({ url }) => {
      routeNativeUrl(url);
    });
    // The mounted router owns Back, including direct-link section fallbacks.
    App.addListener("backButton", () => {
      const event = new Event(NATIVE_BACK_EVENT, { cancelable: true });
      window.dispatchEvent(event);
      if (!event.defaultPrevented && window.location.pathname === '/') void App.exitApp();
    });
  } catch (e) {
    console.warn("[capacitor] app listener failed", e);
  }

  // Downloads and "save" buttons go to the phone's share sheet; the web view cannot download on its own.
  try {
    const [{ installNativeDownloads }, { toast }] = await Promise.all([import("@/lib/nativeFiles"), import("sonner")]);
    installNativeDownloads((message) => toast.error(message));
  } catch (e) {
    console.warn("[capacitor] download handling failed", e);
  }

  // Deep-link when a native push notification is tapped. The payload's
  // `link`/`url` (set by our notification senders) routes to the right screen.
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      const data = (action?.notification?.data ?? {}) as Record<string, string>;
      const target = data.link || data.url;
      if (target && typeof target === "string" && target.startsWith("/")) {
        // Defer to next tick so the web view is ready to navigate.
        setTimeout(() => { window.location.href = target; }, 0);
      }
    });
  } catch (e) {
    console.warn("[capacitor] push tap listener failed", e);
  }
}


/**
 * Native share via Capacitor when available, falling back to navigator.share,
 * then to a clipboard copy. Returns true if anything succeeded.
 */
export async function nativeShare(opts: { title?: string; text?: string; url: string }): Promise<boolean> {
  if (isNative()) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ title: opts.title, text: opts.text, url: opts.url, dialogTitle: opts.title });
      return true;
    } catch (e: any) {
      if (e?.message?.includes("cancel")) return false;
      console.warn("[capacitor] native share failed", e);
    }
  }
  if (typeof navigator !== "undefined" && (navigator as any).share) {
    try {
      await (navigator as any).share({ title: opts.title, text: opts.text, url: opts.url });
      return true;
    } catch {
      return false;
    }
  }
  try {
    await navigator.clipboard.writeText(opts.url);
    return true;
  } catch {
    return false;
  }
}

/** Lightweight haptic tap — silent no-op on web. */
export async function hapticTap(style: "light" | "medium" | "heavy" = "light"): Promise<void> {
  if (!isNative()) return;
  try {
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({
      style: style === "heavy" ? ImpactStyle.Heavy : style === "medium" ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {
    /* swallow */
  }
}
