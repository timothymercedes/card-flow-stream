import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { brandLogo as logo } from "@/lib/brand";
import { isNative } from "@/lib/capacitor";
import { appReturnLink, browserPlatform, sealTokens, type SessionTokens } from "@/lib/nativeOAuthReturn";

/**
 * Where Google/Apple sign-in returns when it was started from the phone app in the phone's browser.
 * Inside the app it finishes the sign-in. In the browser it seals the session for the app that asked for it,
 * forgets it here, and reopens the app. See src/lib/nativeOAuthReturn.ts.
 */
export const Route = createFileRoute("/auth_/callback")({
  component: AuthCallback,
  head: () => ({ meta: [
    { title: "Finishing sign-in — PullBid Live" },
    { name: "description", content: "Returning you to PullBid Live after sign-in." },
    { name: "robots", content: "noindex" },
  ] }),
});

type View = { step: "working" } | { step: "open-app"; link: string } | { step: "problem"; message: string; link?: string };

function readParams(): URLSearchParams {
  const params = new URLSearchParams(window.location.search);
  new URLSearchParams(window.location.hash.replace(/^#/, "")).forEach((value, key) => params.set(key, value));
  return params;
}

/** The session the sign-in service returned: from the address, or already taken from it by the session library. */
async function returnedTokens(params: URLSearchParams): Promise<SessionTokens | null> {
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (access_token && refresh_token) return { access_token, refresh_token };
  const { supabase } = await import("@/integrations/supabase/client");
  const { data } = await supabase.auth.getSession();
  return data.session ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token } : null;
}

/** The app owns this session from here on. Keeping a second copy in the browser would make the two sign each other out. */
async function forgetSessionInThisBrowser() {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    await supabase.auth.stopAutoRefresh();
  } catch { /* nothing to stop */ }
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      Object.keys(store).filter((key) => /^sb-.*-auth-token/.test(key)).forEach((key) => store.removeItem(key));
    } catch { /* storage unavailable */ }
  }
}

function AuthCallback() {
  const [view, setView] = useState<View>({ step: "working" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = readParams();
      const here = new URL(window.location.href);
      // The address must not keep the session once it has been read.
      window.history.replaceState(null, "", "/auth/callback");

      if (isNative()) {
        const { completeOAuthCallback } = await import("@/lib/capacitor");
        const next = await completeOAuthCallback(here, "/auth/callback");
        window.location.replace(next);
        return;
      }

      const platform = browserPlatform(navigator.userAgent);
      const k = params.get("k");
      const failure = params.get("error_description") || params.get("error");
      if (failure) {
        const link = k ? appReturnLink(platform, { error: failure.slice(0, 200) }) : undefined;
        if (!cancelled) setView(link ? { step: "problem", message: "Sign-in did not finish. Go back to the app and try again.", link } : { step: "problem", message: "Sign-in did not finish. Please try again." });
        return;
      }
      if (!k) {
        // Not an app sign-in: an ordinary website visitor landed here.
        window.location.replace("/");
        return;
      }
      const tokens = await returnedTokens(params);
      if (!tokens) {
        if (!cancelled) setView({ step: "problem", message: "Sign-in did not finish. Go back to the app and try again." });
        return;
      }
      const sealed = await sealTokens(k, tokens);
      await forgetSessionInThisBrowser();
      const link = appReturnLink(platform, sealed);
      if (cancelled) return;
      setView({ step: "open-app", link });
      // Phones may ignore an automatic hand-over; the button below does the same on a tap.
      window.location.href = link;
    })().catch(() => { if (!cancelled) setView({ step: "problem", message: "Sign-in did not finish. Go back to the app and try again." }); });
    return () => { cancelled = true; };
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      <img src={logo} alt="PullBid Live" width={72} height={72} className="h-18 w-18 object-contain" />
      {view.step === "working" && <p className="text-sm text-muted-foreground" role="status">Finishing sign-in…</p>}
      {view.step === "open-app" && (<>
        <h1 className="text-lg font-bold">You're signed in</h1>
        <p className="text-sm text-muted-foreground">Go back to the PullBid Live app to continue.</p>
        <a href={view.link} data-testid="return-to-app" className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Return to the app</a>
      </>)}
      {view.step === "problem" && (<>
        <h1 className="text-lg font-bold">Sign-in didn't finish</h1>
        <p className="text-sm text-muted-foreground" role="alert">{view.message}</p>
        {view.link
          ? <a href={view.link} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Return to the app</a>
          : <a href="/auth" className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Back to sign in</a>}
      </>)}
    </main>
  );
}
