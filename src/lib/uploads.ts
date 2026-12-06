// The app's single upload queue. Pages add work with the helpers in uploadTasks.ts; the tray at the
// root of the app (components/UploadManager.tsx) shows it. Nothing here runs on the server.
import { createUploadManager } from "./uploadManager";
import { browserUploadPersistence } from "./uploadPersistence";

type Locks = { request<T>(name: string, options: { ifAvailable: boolean }, run: (lock: unknown) => Promise<T>): Promise<T> };

export const uploads = createUploadManager({
  persistence: browserUploadPersistence(),
  online: () => typeof navigator === "undefined" || navigator.onLine !== false,
  onOnline: (listener) => { window.addEventListener("online", listener); return () => window.removeEventListener("online", listener); },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  // Two open tabs never run the same saved upload.
  lock: async (id, run) => {
    const locks = (navigator as Navigator & { locks?: Locks }).locks;
    if (!locks) return run();
    return locks.request(`pullbid-upload-${id}`, { ifAvailable: true }, async (lock) => (lock ? run() : ("busy" as const)));
  },
  now: () => Date.now(),
  newId: () => crypto.randomUUID(),
});

export const UPLOAD_FINISHED_EVENT = "pb:upload-finished";
