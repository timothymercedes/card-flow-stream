import { useEffect, useState, type RefObject } from "react";

/** True once the element has come within `margin` of the screen; it then stays true. */
export function useNearViewport(ref: RefObject<Element | null>, margin = "600px") {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); observer.disconnect(); } }, { rootMargin: margin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, near, margin]);
  return near;
}

/** Like useNearViewport, for an element kept in state (a callback ref): it follows the element when it is replaced. */
export function useElementNear(el: Element | null, margin = "600px") {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !el) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); observer.disconnect(); } }, { rootMargin: margin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, near, margin]);
  return near;
}

/** True while the element (kept in state) is on or close to the screen right now; false again once it leaves. */
export function useElementOnScreen(el: Element | null, margin = "300px") {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!el) { setOn(false); return; }
    if (typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const observer = new IntersectionObserver((entries) => { for (const e of entries) setOn(e.isIntersecting); }, { rootMargin: margin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, margin]);
  return on;
}
