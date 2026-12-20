import { describe, expect, it } from "vitest";
import { createMediaDelivery } from "./mediaDelivery";

function harness(refuse: () => boolean = () => false) {
  const calls: string[] = [], revoked: string[] = [], timers: Array<{ run: () => void; cleared: boolean }> = [];
  let n = 0;
  const store = createMediaDelivery({
    load: async (reference, identity) => { calls.push(`${reference}|${identity}`); if (refuse()) throw new Error("refused"); return `blob:${++n}`; },
    revoke: (url) => { revoked.push(url); },
    setTimer: (run) => { const t = { run, cleared: false }; timers.push(t); return t; },
    clearTimer: (t) => { (t as { cleared: boolean }).cleared = true; },
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const runTimers = () => { for (const t of timers.splice(0)) if (!t.cleared) t.run(); };
  return { store, calls, revoked, flush, runTimers };
}

describe("one authorized delivery per picture and viewer", () => {
  it("the same picture shown in four places is requested once and shown in all four", async () => {
    const h = harness(); let told = 0;
    for (let i = 0; i < 4; i += 1) h.store.watch("/api/storage-media?bucket=avatars&path=a.jpg", "viewer-1", () => { told += 1; });
    await h.flush();
    expect(h.calls).toHaveLength(1);
    expect(told).toBe(4);
    expect(h.store.url("/api/storage-media?bucket=avatars&path=a.jpg", "viewer-1")).toBe("blob:1");
  });
  it("a picture authorized for one viewer is never handed to another", async () => {
    const h = harness();
    const stop = h.store.watch("ref", "viewer-1", () => {});
    await h.flush();
    stop();
    h.store.watch("ref", "viewer-2", () => {});
    await h.flush();
    expect(h.calls).toEqual(["ref|viewer-1", "ref|viewer-2"]);
    expect(h.revoked).toContain("blob:1");
    expect(h.store.url("ref", "viewer-1")).toBeUndefined();
  });
  it("a refusal removes the picture everywhere at once", async () => {
    let refuse = false; const h = harness(() => refuse);
    h.store.watch("ref", "viewer-1", () => {}); h.store.watch("ref", "viewer-1", () => {});
    await h.flush();
    expect(h.store.url("ref", "viewer-1")).toBe("blob:1");
    refuse = true; h.store.recheck(); await h.flush();
    expect(h.store.url("ref", "viewer-1")).toBeUndefined();
    expect(h.revoked).toEqual(["blob:1"]);
  });
  it("a permission change asks the server again, once per picture, and keeps the picture up meanwhile", async () => {
    const h = harness();
    h.store.watch("ref", "viewer-1", () => {}); h.store.watch("ref", "viewer-1", () => {});
    await h.flush();
    h.store.recheck();
    expect(h.store.url("ref", "viewer-1")).toBe("blob:1");
    await h.flush();
    expect(h.calls).toHaveLength(2);
    expect(h.store.url("ref", "viewer-1")).toBe("blob:2");
    expect(h.revoked).toEqual(["blob:1"]);
  });
  it("a hidden page holds no pictures, and they come back when it is shown again", async () => {
    const h = harness();
    h.store.watch("ref", "viewer-1", () => {});
    await h.flush();
    h.store.dropAll();
    expect(h.store.url("ref", "viewer-1")).toBeUndefined();
    expect(h.revoked).toEqual(["blob:1"]);
    h.store.resume(); await h.flush();
    expect(h.store.url("ref", "viewer-1")).toBe("blob:2");
  });
  it("an unused picture is released after a short while, and reused if the page returns first", async () => {
    const h = harness();
    const stop = h.store.watch("ref", "viewer-1", () => {});
    await h.flush(); stop();
    h.store.watch("ref", "viewer-1", () => {});
    await h.flush();
    expect(h.calls).toHaveLength(1);
    h.runTimers();
    expect(h.store.url("ref", "viewer-1")).toBe("blob:1");
    const h2 = harness();
    const stop2 = h2.store.watch("ref", "viewer-1", () => {});
    await h2.flush(); stop2(); h2.runTimers();
    expect(h2.revoked).toEqual(["blob:1"]);
    expect(h2.store.size()).toBe(0);
  });
});
