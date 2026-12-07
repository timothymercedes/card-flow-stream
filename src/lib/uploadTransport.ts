// Sends one file to storage with real progress and a working cancel. Files over 6 MB use the
// resumable protocol, so a dropped connection or a reopened app continues instead of starting over.
import { supabase } from "@/integrations/supabase/client";
import { fatal } from "./uploadManager";

export const RESUMABLE_FROM_BYTES = 6 * 1024 * 1024;
const STALL_MS = 90_000;
export type ObjectUpload = { bucket: string; path: string; blob: Blob; contentType: string; cacheControl?: string; signal?: AbortSignal; onProgress?: (fraction: number) => void };

const base = () => import.meta.env["VITE_SUPABASE_URL"] as string;
const anonKey = () => import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
const alreadyStored = (status: number, text: string) => status === 409 || /Duplicate|already exists/i.test(text);

/** Why storage refused, in words a member can act on. Refusals that a retry cannot fix are fatal. */
export function storageRefusal(status: number, text: string): Error {
  if (status === 413 || /too large|exceeded the maximum/i.test(text)) return fatal("This file is larger than the upload limit.");
  if (status === 401) return fatal("You were signed out. Sign in again, then retry.");
  if (status === 403 || /row-level security|not authorized|access denied/i.test(text)) return fatal("Access was refused for this upload. Sign in again, then retry.");
  if (/bucket not found/i.test(text)) return fatal("This kind of upload is not switched on yet.");
  if (status === 400 || status === 415 || status === 422) return fatal(/mime|type/i.test(text) ? "This file type is not allowed here." : "This file could not be accepted.");
  return new Error("The upload was interrupted.");
}
async function token() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw fatal("You were signed out. Sign in again, then retry.");
  return data.session.access_token;
}

/** Calls `drop` when the device goes offline or nothing has moved for 90 seconds; returns the cleanup and a progress tick. */
function watchConnection(drop: () => void) {
  let timer = setTimeout(drop, STALL_MS);
  const offline = () => drop();
  window.addEventListener("offline", offline);
  return {
    moved: () => { clearTimeout(timer); timer = setTimeout(drop, STALL_MS); },
    stop: () => { clearTimeout(timer); window.removeEventListener("offline", offline); },
  };
}

function direct(o: ObjectUpload, bearer: string) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let dropped = false;
    // A lost connection is noticed at once instead of waiting for the request to time out.
    const watch = watchConnection(() => { dropped = true; xhr.abort(); });
    const settle = (run: () => void) => { watch.stop(); run(); };
    xhr.open("POST", `${base()}/storage/v1/object/${o.bucket}/${o.path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${bearer}`);
    xhr.setRequestHeader("apikey", anonKey());
    xhr.setRequestHeader("Content-Type", o.contentType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", `max-age=${o.cacheControl ?? "3600"}`);
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => { watch.moved(); if (e.lengthComputable && e.total) o.onProgress?.(e.loaded / e.total); };
    // 409 means an earlier attempt of this same task already stored the file.
    xhr.onload = () => settle(() => { if ((xhr.status >= 200 && xhr.status < 300) || alreadyStored(xhr.status, xhr.responseText)) { o.onProgress?.(1); resolve(); } else reject(storageRefusal(xhr.status, xhr.responseText)); });
    xhr.onerror = () => settle(() => reject(new Error("The connection dropped while uploading.")));
    xhr.ontimeout = () => settle(() => reject(new Error("The upload took too long.")));
    xhr.onabort = () => settle(() => reject(new Error(dropped ? "The connection dropped while uploading." : "aborted")));
    if (o.signal) { if (o.signal.aborted) { settle(() => reject(new Error("aborted"))); return; } o.signal.addEventListener("abort", () => xhr.abort(), { once: true }); }
    xhr.send(o.blob);
  });
}

async function resumable(o: ObjectUpload, bearer: string) {
  const tus = await import("tus-js-client");
  await new Promise<void>((resolve, reject) => {
    let finished = false;
    const done = (run: () => void) => { if (finished) return; finished = true; watch.stop(); run(); };
    const watch = watchConnection(() => { void upload.abort(); done(() => reject(new Error("The connection dropped while uploading."))); });
    const upload: InstanceType<typeof tus.Upload> = new tus.Upload(o.blob, {
      endpoint: `${base()}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000],
      headers: { authorization: `Bearer ${bearer}`, apikey: anonKey(), "x-upsert": "false" },
      uploadDataDuringCreation: true, removeFingerprintOnSuccess: true, chunkSize: RESUMABLE_FROM_BYTES,
      metadata: { bucketName: o.bucket, objectName: o.path, contentType: o.contentType, cacheControl: o.cacheControl ?? "3600" },
      // The same task always resumes its own partial upload, never another file's.
      fingerprint: async () => `pullbid-${o.bucket}-${o.path}-${o.blob.size}`,
      onProgress: (sent, total) => { watch.moved(); if (total) o.onProgress?.(sent / total); },
      onSuccess: () => done(() => { o.onProgress?.(1); resolve(); }),
      onError: (error) => {
        const res = (error as { originalResponse?: { getStatus(): number; getBody(): string } | null }).originalResponse;
        const status = res?.getStatus() ?? 0, body = res?.getBody() ?? "";
        done(() => { if (alreadyStored(status, body)) { o.onProgress?.(1); resolve(); } else reject(status ? storageRefusal(status, body) : new Error("The connection dropped while uploading.")); });
      },
    });
    if (o.signal) { if (o.signal.aborted) { done(() => reject(new Error("aborted"))); return; } o.signal.addEventListener("abort", () => { void upload.abort(); done(() => reject(new Error("aborted"))); }, { once: true }); }
    void upload.findPreviousUploads().then((previous) => { const last = previous[0]; if (last) upload.resumeFromPreviousUpload(last); upload.start(); }, () => upload.start());
  });
}

/** Stores the file; resolves only once storage has confirmed it. */
export async function uploadObject(o: ObjectUpload): Promise<void> {
  const bearer = await token();
  if (o.blob.size > RESUMABLE_FROM_BYTES) return resumable(o, bearer);
  return direct(o, bearer);
}
