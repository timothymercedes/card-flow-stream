import { useEffect } from "react";

/**
 * Opens the exact item an address points at (for example an offer a notice is about): once the page's
 * content is ready, the element named after the # is brought to the middle of the screen and outlined
 * for a few seconds. `resolve` turns a general name such as "offer" into the id of the element to show;
 * pass a stable function (useCallback). Does nothing when the element is not on the page.
 */
export function useHashHighlight(ready: unknown, resolve?: (hash: string) => string | null) {
  useEffect(() => {
    if (!ready) return;
    let timer: number | undefined, marked: HTMLElement | null = null;
    const run = () => {
      let hash = window.location.hash.replace(/^#/, "");
      try { hash = decodeURIComponent(hash); } catch { /* keep the raw text */ }
      if (!hash) return;
      const id = resolve ? resolve(hash) : hash;
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      marked?.removeAttribute("data-notice-highlight");
      marked = el;
      el.setAttribute("data-notice-highlight", "true");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => el.removeAttribute("data-notice-highlight"), 6000);
    };
    run();
    window.addEventListener("hashchange", run);
    return () => { window.removeEventListener("hashchange", run); window.clearTimeout(timer); marked?.removeAttribute("data-notice-highlight"); };
  }, [ready, resolve]);
}
