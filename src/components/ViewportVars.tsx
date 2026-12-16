import { useEffect } from "react";

/**
 * Touch devices only: publishes the visible part of the screen as --app-vvh (height) and --app-vv-top (offset) on the page,
 * so pop-up windows stay inside it when the keyboard opens. Nothing is remounted, so typed text is kept.
 * Pinch-zoom is ignored (the values would shrink with the zoom), and desktop keeps its plain layout.
 */
export function ViewportVars() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    let frame = 0;
    const apply = () => {
      frame = 0;
      if (vv.scale > 1.01) return;
      root.style.setProperty("--app-vvh", `${Math.round(vv.height)}px`);
      root.style.setProperty("--app-vv-top", `${Math.round(vv.offsetTop)}px`);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(apply); };
    apply();
    vv.addEventListener("resize", queue); vv.addEventListener("scroll", queue); window.addEventListener("orientationchange", queue);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      vv.removeEventListener("resize", queue); vv.removeEventListener("scroll", queue); window.removeEventListener("orientationchange", queue);
      root.style.removeProperty("--app-vvh"); root.style.removeProperty("--app-vv-top");
    };
  }, []);
  return null;
}
