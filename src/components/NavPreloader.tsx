import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { preloadAllowed, preloadTargets, type ConnectionHint } from "@/lib/navPreload";

/**
 * Once the page in front of the member is up and the browser is idle, fetches the code of the other main pages
 * (Home, Live, Market, Community, Chat) one after another, so the first tap on each opens without a wait. Runs once
 * per visit and not at all on data-saving or very slow connections.
 */
export function NavPreloader() {
  const router = useRouter();
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: ConnectionHint }).connection;
    if (!preloadAllowed(connection)) return;
    let stopped = false;
    const run = async () => {
      for (const to of preloadTargets(window.location.pathname)) {
        if (stopped || document.visibilityState !== "visible") return;
        try { await router.preloadRoute({ to } as never); } catch { /* the page still loads normally when opened */ }
      }
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const timer = window.setTimeout(() => { if (idle) idle(() => void run(), { timeout: 4000 }); else void run(); }, 2500);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [router]);
  return null;
}
