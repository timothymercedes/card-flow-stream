// One authorized delivery per picture and viewer, shared by every place on the page that shows it (client-safe).
// Each picture a member is shown is authorized by the server when it is fetched. The same profile picture often
// appears several times on one page (header, post, comment, list), and each place used to ask the server for its
// own copy and again on every return to the tab. Here they share one request and one copy. Nothing about who may
// see a picture changes: the server still decides on every request, a refusal removes the picture everywhere at
// once, a change of permissions asks again, and a hidden page holds no pictures.
export type MediaDeps = {
  /** The picture's bytes as a page-local address, or a rejection when the server refuses. */
  load: (reference: string, identity: string, signal: AbortSignal) => Promise<string>;
  revoke: (url: string) => void;
  /** How long an unused picture is kept for a quick return to the same page (milliseconds). */
  graceMs?: number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};
type Entry = { key: string; reference: string; identity: string; generation: number; url: string | undefined; loading: boolean; refs: number; listeners: Set<() => void>; abort: AbortController | null; timer: unknown };

export function createMediaDelivery(deps: MediaDeps) {
  const entries = new Map<string, Entry>();
  const generationListeners = new Set<() => void>();
  let generation = 0;
  const grace = deps.graceMs ?? 20_000;
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const tell = (entry: Entry) => { for (const listener of [...entry.listeners]) listener(); };
  const forget = (entry: Entry) => {
    entry.abort?.abort(); entry.abort = null; entry.loading = false;
    if (entry.url) { deps.revoke(entry.url); entry.url = undefined; }
    if (entry.timer !== null) { clearTimer(entry.timer); entry.timer = null; }
    if (entries.get(entry.key) === entry && entry.refs === 0) entries.delete(entry.key);
  };
  function fetchInto(entry: Entry) {
    entry.abort?.abort();
    const abort = new AbortController(); entry.abort = abort; entry.loading = true; entry.generation = generation;
    deps.load(entry.reference, entry.identity, abort.signal).then((url) => {
      if (abort.signal.aborted || entry.abort !== abort) { deps.revoke(url); return; }
      const old = entry.url; entry.url = url; entry.loading = false; entry.abort = null;
      tell(entry);
      // The earlier copy stays on screen until the new one is in place, so a recheck never blanks the picture.
      if (old && old !== url) deps.revoke(old);
    }, () => {
      if (abort.signal.aborted || entry.abort !== abort) return;
      // Refused or unreachable: the picture is removed for every place that shows it, at once.
      entry.loading = false; entry.abort = null;
      if (entry.url) { deps.revoke(entry.url); entry.url = undefined; }
      tell(entry);
    });
  }
  return {
    /** A place on the page starts showing a picture. Returns how to stop. */
    watch(reference: string, identity: string, listener: () => void): () => void {
      const key = `${reference}|${identity}`;
      // Another viewer's pictures are never kept once nobody shows them.
      for (const other of [...entries.values()]) if (other.identity !== identity && other.refs === 0) forget(other);
      let entry = entries.get(key);
      if (!entry) { entry = { key, reference, identity, generation: -1, url: undefined, loading: false, refs: 0, listeners: new Set(), abort: null, timer: null }; entries.set(key, entry); }
      const held = entry;
      held.refs += 1; held.listeners.add(listener);
      if (held.timer !== null) { clearTimer(held.timer); held.timer = null; }
      if (held.generation !== generation && !(held.loading && held.generation === generation)) fetchInto(held);
      let stopped = false;
      return () => {
        if (stopped) return; stopped = true;
        held.listeners.delete(listener); held.refs -= 1;
        if (held.refs > 0) return;
        held.timer = setTimer(() => { held.timer = null; if (held.refs === 0) forget(held); }, grace);
      };
    },
    url(reference: string, identity: string): string | undefined { return entries.get(`${reference}|${identity}`)?.url; },
    /** Permissions may have changed: every picture on screen is authorized again (once each), unused ones are dropped. */
    recheck() {
      generation += 1;
      for (const entry of [...entries.values()]) { if (entry.refs === 0) forget(entry); else fetchInto(entry); }
      for (const listener of [...generationListeners]) listener();
    },
    /** The page went out of view: no picture is held while it is hidden. */
    dropAll() {
      generation += 1;
      for (const entry of [...entries.values()]) {
        entry.abort?.abort(); entry.abort = null; entry.loading = false; entry.generation = -1;
        if (entry.url) { deps.revoke(entry.url); entry.url = undefined; }
        if (entry.refs === 0) forget(entry); else tell(entry);
      }
    },
    /** The page is in view again: pictures on screen are fetched again. */
    resume() { for (const entry of [...entries.values()]) if (entry.refs > 0 && !entry.url && !entry.loading) fetchInto(entry); },
    size: () => entries.size,
  };
}
