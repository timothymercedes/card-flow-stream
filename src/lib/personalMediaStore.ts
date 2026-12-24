/**
 * One download per picture or video per page, however many cards show it (a post and each repost of it).
 * Nothing is kept after the last card showing it goes away: the bytes are released and the next card asks the
 * server again, so the server's permission check still decides every download.
 */
export type MediaState = { url: string | null; unavailable: boolean };
type Load = (signal: AbortSignal) => Promise<Blob | null>;
type Entry = { state: MediaState; listeners: Set<(s: MediaState) => void>; generation: number; inFlight: AbortController | null; stop: () => void };
export type MediaEnv = {
  createUrl: (b: Blob) => string; revokeUrl: (u: string) => void; hidden: () => boolean;
  /** Calls `recheck` every minute and whenever the page is looked at again; returns how to stop. */
  watch: (recheck: () => void) => () => void;
};
const browserEnv: MediaEnv = {
  createUrl: (b) => URL.createObjectURL(b), revokeUrl: (u) => URL.revokeObjectURL(u), hidden: () => document.hidden,
  watch: (recheck) => {
    const timer = window.setInterval(recheck, 60_000);
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  },
};

export function createMediaStore(env: MediaEnv = browserEnv) {
  const entries = new Map<string, Entry>();
  /** `key` must name the viewer as well as the media, so one account never receives another's download. */
  function subscribe(key: string, load: Load, listener: (s: MediaState) => void): () => void {
    let entry = entries.get(key);
    if (!entry) {
      const created: Entry = { state: { url: null, unavailable: false }, listeners: new Set(), generation: 0, inFlight: null, stop: () => undefined };
      entry = created;
      const publish = (next: MediaState) => {
        if (created.state.url && created.state.url !== next.url) env.revokeUrl(created.state.url);
        created.state = next; created.listeners.forEach((l) => l(next));
      };
      const reload = async () => {
        const current = ++created.generation;
        created.inFlight?.abort(); const controller = created.inFlight = new AbortController();
        try {
          const bytes = await load(controller.signal);
          if (current !== created.generation) return;
          publish(bytes ? { url: env.createUrl(bytes), unavailable: false } : { url: null, unavailable: true });
        } catch { if (current === created.generation) publish({ url: null, unavailable: true }); }
      };
      // Away from the page the bytes are dropped; coming back asks the server again, as before.
      const recheck = () => { if (env.hidden()) { ++created.generation; created.inFlight?.abort(); publish({ url: null, unavailable: false }); } else void reload(); };
      const unwatch = env.watch(recheck);
      created.stop = () => { ++created.generation; created.inFlight?.abort(); unwatch(); if (created.state.url) env.revokeUrl(created.state.url); created.state = { url: null, unavailable: false }; };
      entries.set(key, created);
      void reload();
    }
    const live = entry;
    live.listeners.add(listener);
    listener(live.state);
    return () => {
      live.listeners.delete(listener);
      if (live.listeners.size === 0 && entries.get(key) === live) { entries.delete(key); live.stop(); }
    };
  }
  return { subscribe, size: () => entries.size };
}
export const personalMediaStore = createMediaStore();
