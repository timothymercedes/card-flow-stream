import { useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { readStoredAppearance } from "@/hooks/useSiteAppearance";
import { APPEARANCE_CHANGED, APPEARANCE_LAST_KEY, APPEARANCE_PREVIEW, DEFAULT_APPEARANCE, appearanceVars, normalizeAppearance, type SiteAppearance } from "@/lib/siteAppearance";

let applied: string[] = [];
// A look being tried on the Appearance page; kept outside the component so a session refresh does not drop it.
let preview: SiteAppearance | null = null;
/** Puts a look on the page root; every page and component reads its colours from there. */
function apply(look: SiteAppearance) {
  const root = document.documentElement;
  const result = appearanceVars(look, window.matchMedia("(prefers-color-scheme: dark)").matches);
  for (const name of applied) if (!(name in result.vars)) root.style.removeProperty(name);
  for (const [name, value] of Object.entries(result.vars)) root.style.setProperty(name, value);
  applied = Object.keys(result.vars);
  root.classList.toggle("dark", result.dark);
  root.classList.toggle("light", !result.dark);
  root.style.colorScheme = result.dark ? "dark" : "light";
  root.dataset["glow"] = result.glow;
  if (result.gradient) root.dataset["appGradient"] = "on"; else delete root.dataset["appGradient"];
}

/** Applies the signed-in member's saved colours everywhere, and a look being tried on the Appearance page. */
export function AppearanceSync() {
  const { user, loading } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    const saved = (): SiteAppearance => {
      if (userId) return readStoredAppearance(userId);
      // While the session is still loading, keep the look this device last used so the page does not flash.
      if (loading) { try { return normalizeAppearance(JSON.parse(localStorage.getItem(APPEARANCE_LAST_KEY) ?? "null")); } catch { return DEFAULT_APPEARANCE; } }
      try { localStorage.removeItem(APPEARANCE_LAST_KEY); } catch { /* nothing stored */ }
      return DEFAULT_APPEARANCE;
    };
    const refresh = () => {
      const look = preview ?? saved();
      if (userId && !preview) { try { localStorage.setItem(APPEARANCE_LAST_KEY, JSON.stringify(look)); } catch { /* optional */ } }
      apply(look);
    };
    const onPreview = (event: Event) => { const detail = (event as CustomEvent<SiteAppearance | null>).detail; preview = detail ? normalizeAppearance(detail) : null; refresh(); };
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    refresh();
    window.addEventListener(APPEARANCE_CHANGED, refresh);
    window.addEventListener(APPEARANCE_PREVIEW, onPreview);
    media.addEventListener("change", refresh);
    return () => { window.removeEventListener(APPEARANCE_CHANGED, refresh); window.removeEventListener(APPEARANCE_PREVIEW, onPreview); media.removeEventListener("change", refresh); };
  }, [userId, loading]);
  return null;
}
