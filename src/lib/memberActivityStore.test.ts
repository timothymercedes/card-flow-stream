import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (message: { payload?: Record<string, unknown> }) => void;
const calls: { fn: string; args: any }[] = [];
const channels = new Map<string, { handlers: Map<string, Handler>; removed: boolean; private: boolean }>();
let answers: Record<string, (args: any) => { data?: unknown; error?: unknown }> = {};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: any) => { calls.push({ fn, args }); return Promise.resolve(answers[fn]?.(args) ?? { data: [], error: null }); },
    channel: (topic: string, options?: { config?: { private?: boolean } }) => {
      const entry = { handlers: new Map<string, Handler>(), removed: false, private: !!options?.config?.private };
      channels.set(topic, entry);
      const api = {
        topic,
        on: (_kind: string, filter: { event: string }, handler: Handler) => { entry.handlers.set(filter.event, handler); return api; },
        subscribe: (cb?: (status: string) => void) => { cb?.("SUBSCRIBED"); return api; },
      };
      return api;
    },
    removeChannel: (channel: { topic: string }) => { const held = channels.get(channel.topic); if (held) held.removed = true; return Promise.resolve("ok"); },
  },
}));

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const now = Date.parse("2026-12-18T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

async function load() {
  vi.resetModules();
  return import("./memberActivityStore");
}
const settle = async () => { await vi.advanceTimersByTimeAsync(60); };

describe("shared member activity store", () => {
  beforeEach(() => {
    calls.length = 0; channels.clear(); answers = {};
    vi.useFakeTimers(); vi.setSystemTime(now);
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("window", {});
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("asks once for every picture on the page together, and shows nothing for a hidden member", async () => {
    answers = { member_activity: () => ({ data: [{ member_id: A, beat_at: iso(now - 5_000), seen_at: iso(now - 5_000), topic: "activity:ka" }, { member_id: B, beat_at: null, seen_at: null, topic: null }], error: null }) };
    const store = await load();
    store.setActivityViewer("viewer");
    store.watchMemberActivity(A); store.watchMemberActivity(A); store.watchMemberActivity(B); store.watchMemberActivity(C);
    await settle();
    const activity = calls.filter((c) => c.fn === "member_activity");
    expect(activity).toHaveLength(1);
    expect([...activity[0]!.args._ids].sort()).toEqual([A, B, C]);
    expect(store.memberActivityState(A)).toBe("active");
    expect(store.memberActivityState(B)).toBe("offline");
    expect(store.memberActivityState(C)).toBe("none"); // no row: hidden, never "offline"
    expect(channels.get("activity:ka")?.private).toBe(true);
  });

  it("turns yellow and then gray by the clock, without asking the server again", async () => {
    answers = { member_activity: () => ({ data: [{ member_id: A, beat_at: iso(now - 5_000), seen_at: null, topic: "activity:ka" }], error: null }) };
    const store = await load();
    store.setActivityViewer("viewer"); store.watchMemberActivity(A); await settle();
    const before = calls.length;
    await vi.advanceTimersByTimeAsync(150_000);
    expect(store.memberActivityState(A)).toBe("recent");
    await vi.advanceTimersByTimeAsync(13 * 60_000);
    expect(store.memberActivityState(A)).toBe("offline");
    expect(calls.filter((c, i) => i >= before && c.fn === "member_activity").length).toBeLessThanOrEqual(5); // only the slow safety refresh
  });

  it("follows live updates: active again at once, offline at once on sign-out, asks again when told to", async () => {
    let row: any = { member_id: A, beat_at: null, seen_at: null, topic: "activity:ka" };
    answers = { member_activity: () => ({ data: row ? [row] : [], error: null }) };
    const store = await load();
    let notified = 0; store.subscribeMemberActivity(() => { notified += 1; });
    store.setActivityViewer("viewer"); store.watchMemberActivity(A); await settle();
    expect(store.memberActivityState(A)).toBe("offline");
    const before = calls.length;
    channels.get("activity:ka")!.handlers.get("beat")!({ payload: { at: iso(Date.now()) } });
    expect(store.memberActivityState(A)).toBe("active");
    channels.get("activity:ka")!.handlers.get("out")!({});
    expect(store.memberActivityState(A)).toBe("offline");
    expect(calls.length).toBe(before); // no request for either change
    expect(notified).toBeGreaterThanOrEqual(2);
    row = null; // the member chose Nobody: the old channel says "ask again" and the answer has no row
    channels.get("activity:ka")!.handlers.get("refresh")!({});
    await settle();
    expect(store.memberActivityState(A)).toBe("none");
    expect(channels.get("activity:ka")!.removed).toBe(true);
  });

  it("shows the public LIVE badge even for a hidden member and for signed-out visitors", async () => {
    answers = { member_live_now: () => ({ data: [{ host_id: A, show_id: "show-1" }], error: null }) };
    const store = await load();
    store.watchMemberActivity(A); await settle(); // no viewer set: signed out
    expect(calls.some((c) => c.fn === "member_activity")).toBe(false);
    expect(store.memberActivityState(A)).toBe("live");
    expect(store.memberLiveShow(A)).toBe("show-1");
    answers = { member_live_now: () => ({ data: [], error: null }) };
    channels.get("live-now")!.handlers.get("changed")!({ payload: { host: A } });
    await settle();
    expect(store.memberActivityState(A)).toBe("none");
  });

  it("forgets everything when the signed-in member changes", async () => {
    answers = { member_activity: (args) => ({ data: args._ids.map((id: string) => ({ member_id: id, beat_at: iso(Date.now()), seen_at: null, topic: null })), error: null }) };
    const store = await load();
    store.setActivityViewer("one"); store.watchMemberActivity(A); await settle();
    expect(store.memberActivityState(A)).toBe("active");
    answers = { member_activity: () => ({ data: [], error: null }) };
    store.setActivityViewer("two");
    expect(store.memberActivityState(A)).toBe("none");
    await settle();
    expect(store.memberActivityState(A)).toBe("none");
  });

  it("before the database change is applied it uses the earlier Messages rule and nothing else", async () => {
    answers = {
      member_activity: () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }),
      member_live_now: () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }),
      dm_presence: () => ({ data: [{ user_id: A, online: true, last_active_at: iso(Date.now() - 1_000) }], error: null }),
    };
    const store = await load();
    store.setActivityViewer("viewer"); store.watchMemberActivity(A); store.watchMemberActivity(B); await settle();
    expect(store.memberActivityState(A)).toBe("active");
    expect(store.memberActivityState(B)).toBe("none");
    expect(channels.has("activity:ka")).toBe(false);
  });
});
