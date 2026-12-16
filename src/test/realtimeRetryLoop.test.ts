import { afterEach, describe, expect, it, vi } from "vitest";

// A channel whose subscribe callback we drive by hand; removing it reports CLOSED, exactly like the real library.
type Fake = { topic: string; state: string; cb: ((s: string, e?: unknown) => void) | null; on: () => Fake; subscribe: (cb: (s: string, e?: unknown) => void) => Fake };
const made: Fake[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: (name: string) => {
      const ch: Fake = { topic: `realtime:${name}`, state: "joining", cb: null, on: () => ch, subscribe: (cb) => { ch.cb = cb; return ch; } };
      made.push(ch);
      return ch;
    },
    removeChannel: (ch: Fake) => { ch.state = "closed"; ch.cb?.("CLOSED"); },
    getChannels: () => [],
  },
}));
vi.mock("@/lib/perfMonitor", () => ({ recordError: () => undefined, recordMetric: () => undefined }));
vi.mock("react", () => ({ useEffect: (fn: () => void) => { fn(); }, useRef: <T,>(v: T) => ({ current: v }), useState: <T,>(v: T) => [v, () => undefined], useSyncExternalStore: () => "connected" }));

afterEach(() => { vi.useRealTimers(); made.length = 0; });

describe("live updates recover from one interruption", () => {
  it("retries once per failure, so removing the old connection never starts an endless reconnect cycle", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { addEventListener: () => undefined }); vi.stubGlobal("document", { addEventListener: () => undefined }); vi.stubGlobal("navigator", { onLine: true });
    const { useRealtimeChannel } = await import("@/lib/realtime");
    useRealtimeChannel({ name: "orders-test" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "orders" } as never, () => undefined));
    expect(made).toHaveLength(1);
    made[0]!.cb?.("CHANNEL_ERROR", new Error("blip"));
    vi.advanceTimersByTime(1_000);
    expect(made).toHaveLength(2); // one retry
    made[1]!.state = "joined"; made[1]!.cb?.("SUBSCRIBED");
    vi.advanceTimersByTime(120_000);
    expect(made).toHaveLength(2); // the healthy connection is left alone
    expect(made[1]!.state).toBe("joined");
  });
});
