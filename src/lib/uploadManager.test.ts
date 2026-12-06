import { describe, expect, it } from "vitest";
import { createUploadManager, fatal, MAX_ATTEMPTS, type UploadEnvironment, type UploadFiles, type UploadTask } from "./uploadManager";

function setup(over: Partial<UploadEnvironment> = {}) {
  const saved = new Map<string, { task: UploadTask; files: UploadFiles }>();
  let n = 0, online = true; const onlineListeners = new Set<() => void>();
  const env: UploadEnvironment = {
    persistence: {
      load: async (userId) => [...saved.values()].filter((s) => s.task.userId === userId),
      save: async (task, files) => { saved.set(task.id, { task, files: files ?? saved.get(task.id)?.files ?? {} }); },
      remove: async (id) => { saved.delete(id); },
    },
    online: () => online, onOnline: (l) => { onlineListeners.add(l); return () => onlineListeners.delete(l); },
    wait: async () => {}, lock: async (_id, run) => run(), now: () => 1000 + n, newId: () => `task-${++n}`, ...over,
  };
  const manager = createUploadManager(env);
  return { manager, saved, env, setOnline: (v: boolean) => { online = v; if (v) onlineListeners.forEach((l) => l()); } };
}
const settled = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const base = { userId: "member-1", kind: "photo", label: "Photo" };

describe("upload manager", () => {
  it("reports Completed only after the handler has stored and saved", async () => {
    const { manager, saved } = setup(); let release!: () => void;
    manager.registerHandler("photo", { run: async (ctx) => { ctx.setStatus("uploading", 0.5); await new Promise<void>((r) => { release = r; }); return "Saved."; } });
    const id = manager.enqueue({ ...base, files: { file: new Blob(["x"]) } });
    await settled();
    expect(manager.getTask(id)?.status).toBe("uploading");
    expect(saved.has(id)).toBe(true);
    release(); const done = await manager.whenDone(id);
    expect(done.status).toBe("completed"); expect(done.message).toBe("Saved."); expect(done.progress).toBe(1);
    expect(saved.has(id)).toBe(false);
  });

  it("returns the running task for a duplicate request instead of uploading twice", async () => {
    const { manager } = setup(); let runs = 0;
    manager.registerHandler("photo", { run: async () => { runs++; await new Promise(() => {}); } });
    const a = manager.enqueue({ ...base, dedupeKey: "same" }), b = manager.enqueue({ ...base, dedupeKey: "same" });
    await settled();
    expect(b).toBe(a); expect(runs).toBe(1); expect(manager.getTasks()).toHaveLength(1);
  });

  it("retries a recoverable failure without repeating a finished step", async () => {
    const { manager } = setup(); let stored = 0, attempts = 0;
    manager.registerHandler("photo", { run: async (ctx) => {
      await ctx.step("stored", async () => { stored++; return true; });
      if (++attempts < 3) throw new Error("connection dropped");
      return "ok";
    } });
    const done = await manager.whenDone(manager.enqueue(base));
    expect(done.status).toBe("completed"); expect(attempts).toBe(3); expect(stored).toBe(1);
  });

  it("stops after the attempt limit, keeps the file, and a manual retry can finish it", async () => {
    const { manager, saved } = setup(); let fail = true, attempts = 0;
    manager.registerHandler("photo", { run: async () => { attempts++; if (fail) throw new Error("server busy"); } });
    const id = manager.enqueue({ ...base, files: { file: new Blob(["x"]) } });
    await expect(manager.whenDone(id)).rejects.toThrow("server busy");
    expect(attempts).toBe(MAX_ATTEMPTS); expect(manager.getTask(id)?.status).toBe("failed");
    expect(saved.get(id)?.files["file"]).toBeInstanceOf(Blob);
    fail = false; manager.retry(id);
    expect((await manager.whenDone(id)).status).toBe("completed");
  });

  it("does not retry a refusal that trying again cannot fix", async () => {
    const { manager } = setup(); let attempts = 0;
    manager.registerHandler("photo", { run: async () => { attempts++; throw fatal("Not allowed"); } });
    await expect(manager.whenDone(manager.enqueue(base))).rejects.toThrow("Not allowed");
    expect(attempts).toBe(1);
  });

  it("waits while offline and continues when the connection returns, without using up attempts", async () => {
    const { manager, setOnline } = setup(); let attempts = 0;
    manager.registerHandler("photo", { run: async () => { if (++attempts === 1) { setOnline(false); throw new Error("connection dropped"); } } });
    const id = manager.enqueue(base); await settled();
    expect(manager.getTask(id)?.status).toBe("waiting"); expect(manager.getTask(id)?.attempt).toBe(0);
    setOnline(true);
    expect((await manager.whenDone(id)).status).toBe("completed"); expect(attempts).toBe(2);
  });

  it("cancels a running upload, cleans up, and never reports it completed", async () => {
    const { manager, saved } = setup(); let cleaned = 0;
    manager.registerHandler("photo", { run: (ctx) => new Promise((_, reject) => ctx.signal.addEventListener("abort", () => reject(new Error("aborted")))), cleanup: async () => { cleaned++; } });
    const id = manager.enqueue({ ...base, files: { file: new Blob(["x"]) } }); await settled();
    const done = manager.whenDone(id); manager.cancel(id);
    await expect(done).rejects.toThrow(); await settled();
    expect(manager.getTask(id)?.status).toBe("cancelled"); expect(cleaned).toBe(1); expect(saved.has(id)).toBe(false);
  });

  it("continues a saved upload after the app is reopened, from the step it had reached", async () => {
    const first = setup(); let stored = 0;
    const handler = (finish: boolean) => ({ run: async (ctx: Parameters<Parameters<typeof first.manager.registerHandler>[1]["run"]>[0]) => {
      await ctx.step("stored", async () => { stored++; return "path-1"; });
      if (!finish) await new Promise(() => {});
      return "done";
    } });
    first.manager.registerHandler("photo", handler(false));
    const id = first.manager.enqueue({ ...base, files: { file: new Blob(["abc"]) } }); await settled();
    expect(first.saved.get(id)?.task.steps["stored"]).toBe("path-1");
    // The app closes; a new one opens on the same device for the same member.
    const second = setup({ persistence: first.env.persistence });
    second.manager.registerHandler("photo", handler(true));
    const events: string[] = []; second.manager.onEvent((e) => events.push(e.type));
    await second.manager.start("member-1");
    expect((await second.manager.whenDone(id)).status).toBe("completed");
    expect(stored).toBe(1); expect(events).toEqual(["resumed", "completed"]);
  });

  it("never loads another member's saved uploads, and sign-out stops work without deleting it", async () => {
    const { manager, saved, env } = setup();
    manager.registerHandler("photo", { run: (ctx) => new Promise((_, reject) => ctx.signal.addEventListener("abort", () => reject(new Error("aborted")))) });
    await manager.start("member-1");
    const id = manager.enqueue({ ...base, files: { file: new Blob(["x"]) } }); await settled();
    manager.stop(); await settled();
    expect(manager.getTasks()).toHaveLength(0); expect(saved.has(id)).toBe(true);
    const other = createUploadManager(env); await other.start("member-2");
    expect(other.getTasks()).toHaveLength(0);
  });

  it("leaves a task to the tab that already runs it", async () => {
    const { manager } = setup({ lock: async () => "busy" });
    manager.registerHandler("photo", { run: async () => "x" });
    manager.enqueue(base); await settled();
    expect(manager.getTasks()).toHaveLength(0);
  });
});
