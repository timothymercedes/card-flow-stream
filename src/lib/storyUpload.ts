// Browser-side helpers for posting a story: shrink the photo first, upload with real progress,
// and retry short network failures so the member's edits are never thrown away.

export const STORY_IMAGE_MAX_SIDE = 1920;

/** Size that fits inside max on the longer side, never enlarging. */
export function fitWithin(width: number, height: number, max = STORY_IMAGE_MAX_SIDE) {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Runs a step again after a short wait; a step can opt out by throwing with `fatal: true`. */
export async function withRetry<T>(run: (attempt: number) => Promise<T>, attempts = 3, waitMs = 800): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try { return await run(attempt); } catch (e) {
      last = e;
      if ((e as { fatal?: boolean } | null)?.fatal || attempt === attempts) break;
      await new Promise((r) => setTimeout(r, waitMs * attempt));
    }
  }
  throw last;
}

export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
}

/** Shrinks a photo to a phone-screen size JPEG. Falls back to the original file when the browser cannot read it. */
export async function compressStoryImage(file: File, quality = 0.85): Promise<{ blob: Blob; type: string; ext: string }> {
  const original = { blob: file as Blob, type: file.type || "image/jpeg", ext: (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg" };
  if (file.type === "image/gif") return original;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx || !width) { bitmap.close(); return original; }
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await canvasBlob(canvas, quality);
    if (!blob || (blob.size >= file.size && file.type === "image/jpeg")) return original;
    return { blob, type: "image/jpeg", ext: "jpg" };
  } catch { return original; }
}

/** A plain coloured 9:16 picture, used for text-only stories. */
export async function solidStoryImage(color: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 720; canvas.height = 1280;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the story");
  ctx.fillStyle = color; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const blob = await canvasBlob(canvas, 0.8);
  if (!blob) throw new Error("Couldn't prepare the story");
  return blob;
}

/** Uploads into the member's own story folder and reports real progress (0 to 1). */
export function uploadStoryFile(opts: { path: string; blob: Blob; type: string; token: string; onProgress: (fraction: number) => void }) {
  const base = import.meta.env["VITE_SUPABASE_URL"] as string, key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/storage/v1/object/stories/${opts.path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${opts.token}`);
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("Content-Type", opts.type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total) opts.onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      // 409 means an earlier attempt already stored this exact file.
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 409 || /Duplicate|already exists/i.test(xhr.responseText)) { opts.onProgress(1); resolve(); return; }
      const err = new Error(xhr.status === 413 ? "This file is too large to upload" : "Upload failed") as Error & { fatal?: boolean };
      if (xhr.status === 400 || xhr.status === 401 || xhr.status === 403 || xhr.status === 413) err.fatal = true;
      reject(err);
    };
    xhr.onerror = () => reject(new Error("Connection lost while uploading"));
    xhr.ontimeout = () => reject(new Error("Upload timed out"));
    xhr.send(opts.blob);
  });
}
