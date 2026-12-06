// One upload queue for the whole app. It lives outside any page, so an upload keeps running while
// the member browses, and each task records the steps it has finished so a retry or a reopened app
// continues from there instead of uploading or posting twice.

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type UploadStatus = "queued" | "preparing" | "uploading" | "saving" | "waiting" | "completed" | "failed" | "cancelled";
export const ACTIVE_STATUSES: readonly UploadStatus[] = ["queued", "preparing", "uploading", "saving", "waiting"];
export const isActive = (s: UploadStatus) => ACTIVE_STATUSES.includes(s);

export type UploadTask = {
  id: string; userId: string; kind: string; label: string; fileName: string | null;
  status: UploadStatus; progress: number; error: string | null; message: string | null;
  attempt: number; createdAt: number; updatedAt: number; dedupeKey: string | null;
  payload: Json; steps: Record<string, Json>;
  /** Saved on this device, so it can continue after the app is closed and reopened. */
  persisted: boolean;
  /** Part of a form still open on a page: no completion notice of its own. */
  quiet: boolean;
  resumed: boolean;
};
export type UploadFiles = Record<string, Blob>;
export type UploadContext = {
  task: Readonly<UploadTask>; files: UploadFiles; signal: AbortSignal;
  setStatus(status: "preparing" | "uploading" | "saving", progress?: number): void;
  setProgress(fraction: number): void;
  /** Runs once per task: a finished step returns its saved result on every later attempt. */
  step<T extends Json>(name: string, run: () => Promise<T>): Promise<T>;
};
export type UploadHandler = {
  /** Resolves only when the file is stored and its record saved; the text is the completion notice. */
  run(ctx: UploadContext): Promise<string | void>;
  /** Removes anything a cancelled task left behind. */
  cleanup?(task: UploadTask): Promise<void>;
};
export type UploadPersistence = {
  load(userId: string): Promise<Array<{ task: UploadTask; files: UploadFiles }>>;
  save(task: UploadTask, files?: UploadFiles): Promise<void>;
  remove(id: string): Promise<void>;
};
export type UploadEnvironment = {
  persistence: UploadPersistence | null;
  online(): boolean;
  onOnline(listener: () => void): () => void;
  wait(ms: number): Promise<void>;
  /** Runs under a lock shared by every open tab; "busy" means another tab already has this task. */
  lock<T>(id: string, run: () => Promise<T>): Promise<T | "busy">;
  now(): number;
  newId(): string;
};
export type UploadEvent = { type: "completed" | "failed" | "cancelled" | "resumed"; task: UploadTask };
export type EnqueueInput = {
  userId: string; kind: string; label: string; fileName?: string | null; payload?: Json; files?: UploadFiles;
  /** A second request with the same key while the first is unfinished returns the first task. */
  dedupeKey?: string | null;
  /** Instead of returning the unfinished task with this key, cancel it and start this one. */
  replaceActive?: boolean;
  persist?: boolean; quiet?: boolean;
};

export const MAX_ATTEMPTS = 3;
export const MAX_PARALLEL = 2;
export const fatal = (message: string) => Object.assign(new Error(message), { fatal: true as const });
const isFatal = (e: unknown) => !!(e as { fatal?: boolean } | null)?.fatal;
const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : "The upload could not be finished.");

export function createUploadManager(env: UploadEnvironment) {
  let tasks: UploadTask[] = [];
  let userId: string | null = null;
  let generation = 0;
  const files = new Map<string, UploadFiles>();
  const handlers = new Map<string, UploadHandler>();
  const controllers = new Map<string, AbortController>();
  const running = new Set<string>();
  const listeners = new Set<() => void>();
  const eventListeners = new Set<(e: UploadEvent) => void>();
  const waiters = new Map<string, Array<{ resolve: (t: UploadTask) => void; reject: (e: Error) => void }>>();

  const find = (id: string) => tasks.find((t) => t.id === id);
  const notify = () => listeners.forEach((l) => l());
  const emit = (type: UploadEvent["type"], task: UploadTask) => eventListeners.forEach((l) => l({ type, task }));
  function patch(id: string, change: Partial<UploadTask>, persist = false) {
    const current = find(id); if (!current) return undefined;
    const next = { ...current, ...change, updatedAt: env.now() };
    tasks = tasks.map((t) => (t.id === id ? next : t)); notify();
    if (persist && next.persisted) void env.persistence?.save(next).catch(() => {});
    return next;
  }
  function settle(task: UploadTask) {
    const list = waiters.get(task.id); if (!list) return;
    waiters.delete(task.id);
    for (const w of list) task.status === "completed" ? w.resolve(task) : w.reject(new Error(task.error || "The upload was cancelled."));
  }
  function finish(id: string, change: Partial<UploadTask>, type: "completed" | "failed" | "cancelled") {
    const done = patch(id, change); if (!done) return;
    if (type === "failed") { if (done.persisted) void env.persistence?.save(done).catch(() => {}); }
    else { files.delete(id); void env.persistence?.remove(id).catch(() => {}); }
    emit(type, done); settle(done);
  }

  async function runTask(id: string, gen: number) {
    const handler = handlers.get(find(id)?.kind ?? "");
    if (!handler) { finish(id, { status: "failed", error: "This upload type is not available in this version of the app." }, "failed"); return; }
    const controller = new AbortController(); controllers.set(id, controller);
    const ctx: UploadContext = {
      get task() { return find(id)!; }, files: files.get(id) ?? {}, signal: controller.signal,
      setStatus: (status, progress) => { if (!controller.signal.aborted) patch(id, progress === undefined ? { status } : { status, progress }, true); },
      setProgress: (fraction) => {
        const t = find(id); if (!t || controller.signal.aborted) return;
        const p = Math.max(0, Math.min(1, fraction));
        if (p === 1 || Math.abs(p - t.progress) >= 0.01) patch(id, { progress: p });
      },
      step: async (name, run) => {
        const saved = find(id)?.steps[name];
        if (saved !== undefined) return saved as never;
        const value = await run();
        const t = find(id); if (t) patch(id, { steps: { ...t.steps, [name]: value } }, true);
        return value;
      },
    };
    const outcome = await env.lock(id, async () => {
      for (;;) {
        const before = find(id); if (!before) return;
        patch(id, { status: "preparing", error: null, attempt: before.attempt + 1 }, true);
        try {
          const message = await handler.run(ctx);
          if (controller.signal.aborted) throw new Error("aborted");
          finish(id, { status: "completed", progress: 1, error: null, message: message || null }, "completed");
          return;
        } catch (e) {
          if (gen !== generation) return; // signed out or switched account: the saved copy resumes later
          const current = find(id); if (!current) return;
          if (controller.signal.aborted) {
            await handler.cleanup?.(current).catch(() => {});
            finish(id, { status: "cancelled", error: null }, "cancelled"); return;
          }
          if (!isFatal(e) && !env.online()) {
            patch(id, { status: "waiting", error: "Waiting for your connection to come back", attempt: current.attempt - 1 }, true);
            await new Promise<void>((resolve) => { const off = env.onOnline(() => { off(); resolve(); }); controller.signal.addEventListener("abort", () => { off(); resolve(); }, { once: true }); });
            if (controller.signal.aborted && gen === generation) { const t = find(id); if (t) { await handler.cleanup?.(t).catch(() => {}); finish(id, { status: "cancelled", error: null }, "cancelled"); } return; }
            if (gen !== generation) return;
            continue;
          }
          if (isFatal(e) || current.attempt >= MAX_ATTEMPTS) { finish(id, { status: "failed", error: messageOf(e) }, "failed"); return; }
          patch(id, { status: "waiting", error: `Trying again (${current.attempt + 1} of ${MAX_ATTEMPTS})` });
          await env.wait(1500 * current.attempt);
          if (gen !== generation) return;
          if (controller.signal.aborted) { const t = find(id); if (t) { await handler.cleanup?.(t).catch(() => {}); finish(id, { status: "cancelled", error: null }, "cancelled"); } return; }
        }
      }
    });
    controllers.delete(id);
    if (outcome === "busy" && gen === generation) { tasks = tasks.filter((t) => t.id !== id); files.delete(id); notify(); }
  }
  function pump() {
    const gen = generation;
    for (const t of tasks) {
      if (running.size >= MAX_PARALLEL) break;
      if (t.status !== "queued" || running.has(t.id)) continue;
      running.add(t.id);
      void runTask(t.id, gen).finally(() => { running.delete(t.id); if (gen === generation) pump(); });
    }
  }

  return {
    registerHandler(kind: string, handler: UploadHandler) { handlers.set(kind, handler); },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    onEvent(listener: (e: UploadEvent) => void) { eventListeners.add(listener); return () => { eventListeners.delete(listener); }; },
    getTasks: () => tasks,
    getTask: find,
    /** Adds a task and returns its id; a duplicate request returns the task already running. */
    enqueue(input: EnqueueInput): string {
      const key = input.dedupeKey ?? null;
      if (key) {
        const existing = tasks.find((t) => t.dedupeKey === key && t.userId === input.userId && isActive(t.status));
        if (existing && !input.replaceActive) return existing.id;
        if (existing) this.cancel(existing.id);
      }
      const now = env.now(), id = env.newId(), persisted = input.persist !== false && !!env.persistence;
      const task: UploadTask = {
        id, userId: input.userId, kind: input.kind, label: input.label, fileName: input.fileName ?? null, status: "queued", progress: 0,
        error: null, message: null, attempt: 0, createdAt: now, updatedAt: now, dedupeKey: key, payload: input.payload ?? null, steps: {},
        persisted, quiet: !!input.quiet, resumed: false,
      };
      files.set(id, input.files ?? {});
      tasks = [...tasks, task]; notify();
      // If this device cannot keep the file (private browsing, storage full) the upload still runs, page open.
      if (persisted) void env.persistence!.save(task, input.files ?? {}).catch(() => { patch(id, { persisted: false }); });
      pump();
      return id;
    },
    retry(id: string) {
      const t = find(id); if (!t || t.status !== "failed") return;
      patch(id, { status: "queued", attempt: 0, error: null, progress: 0 }, true); pump();
    },
    cancel(id: string) {
      const t = find(id); if (!t || t.status === "completed" || t.status === "cancelled") return;
      const controller = controllers.get(id);
      if (controller) { controller.abort(); return; }
      void handlers.get(t.kind)?.cleanup?.(t).catch(() => {});
      finish(id, { status: "cancelled", error: null }, "cancelled");
    },
    /** Removes a finished, failed or cancelled row from the list. */
    dismiss(id: string) {
      const t = find(id); if (!t || isActive(t.status)) return;
      if (t.status === "failed") void handlers.get(t.kind)?.cleanup?.(t).catch(() => {});
      tasks = tasks.filter((x) => x.id !== id); files.delete(id); notify();
      void env.persistence?.remove(id).catch(() => {});
    },
    clearFinished() { for (const t of tasks) if (t.status === "completed" || t.status === "cancelled") this.dismiss(t.id); },
    /** Resolves when the task is stored and saved; rejects with the reason when it fails or is cancelled. */
    whenDone(id: string): Promise<UploadTask> {
      const t = find(id);
      if (!t) return Promise.reject(new Error("The upload was not found."));
      if (t.status === "completed") return Promise.resolve(t);
      if (t.status === "failed" || t.status === "cancelled") return Promise.reject(new Error(t.error || "The upload was cancelled."));
      return new Promise((resolve, reject) => { waiters.set(id, [...(waiters.get(id) ?? []), { resolve, reject }]); });
    },
    /** Called when a member is signed in: brings back uploads this device saved for them. */
    async start(forUser: string) {
      if (userId === forUser) return;
      this.stop(); userId = forUser; const gen = generation;
      const saved = await env.persistence?.load(forUser).catch(() => []) ?? [];
      if (gen !== generation) return;
      for (const { task, files: f } of saved) {
        if (find(task.id)) continue;
        const resumed = isActive(task.status);
        const restored: UploadTask = { ...task, status: resumed ? "queued" : task.status, attempt: 0, progress: resumed ? 0 : task.progress, resumed: true, persisted: true };
        files.set(task.id, f); tasks = [...tasks, restored];
        if (resumed) emit("resumed", restored);
      }
      notify(); pump();
    },
    /** Called on sign-out: stops work in this tab; saved tasks wait for the same member to return. */
    stop() {
      generation++; userId = null;
      for (const c of controllers.values()) c.abort();
      controllers.clear(); running.clear();
      for (const t of tasks) settle({ ...t, status: "cancelled", error: "You signed out before the upload finished." });
      tasks = []; files.clear(); notify();
    },
  };
}
export type UploadManager = ReturnType<typeof createUploadManager>;
