import type { Json } from "@/integrations/supabase/types";

export const LIVE_NOTICE_KEY = "live_participation";
export function liveNoticeOptIn(prefs: unknown): boolean {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return false;
  const choice = (prefs as Record<string, unknown>)[LIVE_NOTICE_KEY];
  return !!choice && typeof choice === "object" && !Array.isArray(choice)
    && (choice as Record<string, unknown>)["announce"] === true;
}
export function withLiveNoticeOptIn(prefs: Json, on: boolean): NonNullable<Json> {
  const current = prefs && typeof prefs === "object" && !Array.isArray(prefs) ? prefs : {};
  return { ...current, [LIVE_NOTICE_KEY]: { announce: on } };
}
/** Every active device must explicitly consent. Older/unknown clients fail closed. */
export function presenceNoticeAllowed(entries: readonly { liveNoticeOptIn?: unknown; quiet?: unknown }[]): boolean {
  return entries.length > 0 && entries.every((entry) => entry.liveNoticeOptIn === true && entry.quiet !== true);
}