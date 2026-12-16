/**
 * Live Sale evidence — browser capture. Pictures and clips come only from the seller's live camera
 * picture on the show page; there is no file-picker path, so a catalog or saved image can never be sent.
 */
import { supabase } from "@/integrations/supabase/client";
import { looksBlank, looksFrozen, type CaptureSource } from "./saleEvidence";

export type Shot = { blob: Blob; capturedAt: string; blank: boolean };

function lumaOf(source: CanvasImageSource): number[] {
  const c = document.createElement("canvas"); c.width = 24; c.height = 24;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(source, 0, 0, 24, 24);
  const d = ctx.getImageData(0, 0, 24, 24).data; const out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push(0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0));
  return out;
}

/** A still frame of what the seller's camera shows right now. */
export async function grabPhoto(video: HTMLVideoElement | null): Promise<Shot | null> {
  try {
    if (!video || !video.videoWidth || video.readyState < 2) return null;
    const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (!blob) return null;
    return { blob, capturedAt: new Date().toISOString(), blank: looksBlank(lumaOf(canvas)) };
  } catch { return null; }
}

export function cameraStreamOf(video: HTMLVideoElement | null): MediaStream | null {
  if (!video) return null;
  try {
    const src = video.srcObject instanceof MediaStream ? video.srcObject : (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.() ?? null;
    const track = src?.getVideoTracks().find((t) => t.readyState === "live");
    return track ? new MediaStream([track]) : null;
  } catch { return null; }
}

const CLIP_TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
export function clipMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return CLIP_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

type Slot = { rec: MediaRecorder; chunks: Blob[]; startedAt: number };
export type Clip = { blob: Blob; capturedAt: string; durationMs: number };

/**
 * Keeps the last few seconds of the camera at all times by running two overlapping recorders,
 * restarting the older one every `stepMs`. A cut therefore always contains at least `stepMs`
 * of footage from before the sale, plus the moments after it.
 */
export class RollingClipRecorder {
  private slots: Slot[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private cutting = false;
  private stream: MediaStream | null = null;
  constructor(private readonly stepMs = 3000) {}

  get running(): boolean { return this.slots.some((s) => s.rec.state === "recording"); }

  private open(): Slot | null {
    const mime = clipMimeType();
    if (!this.stream || !mime) return null;
    try {
      const rec = new MediaRecorder(this.stream, { mimeType: mime, videoBitsPerSecond: 1_200_000 });
      const slot: Slot = { rec, chunks: [], startedAt: Date.now() };
      rec.ondataavailable = (e) => { if (e.data.size) slot.chunks.push(e.data); };
      rec.start();
      return slot;
    } catch { return null; }
  }
  private close(slot: Slot) { try { slot.rec.ondataavailable = null; if (slot.rec.state !== "inactive") slot.rec.stop(); } catch { /* already stopped */ } }

  start(stream: MediaStream): boolean {
    this.stop();
    this.stream = stream;
    const first = this.open();
    if (!first) return false;
    this.slots = [first];
    this.timer = setInterval(() => {
      if (this.cutting) return;
      if (this.slots.length >= 2) { const old = this.slots.shift(); if (old) this.close(old); }
      const next = this.open(); if (next) this.slots.push(next);
    }, this.stepMs);
    return true;
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null; this.slots.forEach((s) => this.close(s)); this.slots = []; this.cutting = false;
  }

  /** Ends the longest-running recording `postMs` after the sale and returns it as one playable file. */
  async cut(postMs = 1500): Promise<Clip | null> {
    const slot = this.slots[0];
    if (this.cutting || !slot || slot.rec.state !== "recording") return null;
    this.cutting = true;
    try {
      await new Promise((r) => setTimeout(r, postMs));
      const done = new Promise<void>((res) => { slot.rec.onstop = () => res(); });
      slot.rec.stop();
      await Promise.race([done, new Promise((r) => setTimeout(r, 3000))]);
      const blob = new Blob(slot.chunks, { type: slot.rec.mimeType.split(";")[0] ?? "video/webm" });
      this.slots = this.slots.filter((s) => s !== slot);
      if (!this.slots.length) { const next = this.open(); if (next) this.slots.push(next); }
      return blob.size > 2000 ? { blob, capturedAt: new Date().toISOString(), durationMs: Date.now() - slot.startedAt } : null;
    } catch { return null; } finally { this.cutting = false; }
  }
}

export type PlaybackCheck = { ok: true; flags: ("blank" | "frozen")[] } | { ok: false; reason: string };
/** Really plays the file: it must load, show a picture and advance in time. Also flags blank or frozen footage. */
export async function verifyPlayable(blob: Blob): Promise<PlaybackCheck> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  const waitFor = (event: string, ms: number) => new Promise<boolean>((res) => {
    const t = setTimeout(() => res(false), ms);
    v.addEventListener(event, () => { clearTimeout(t); res(true); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(t); res(false); }, { once: true });
  });
  try {
    const loaded = waitFor("loadeddata", 8000);
    v.src = url;
    if (!(await loaded) || !v.videoWidth) return { ok: false, reason: "file would not open" };
    const first = lumaOf(v);
    await v.play().catch(() => undefined);
    const start = performance.now();
    while (v.currentTime < 0.4 && !v.ended && performance.now() - start < 5000) await new Promise((r) => setTimeout(r, 80));
    if (v.currentTime <= 0.05) return { ok: false, reason: "file would not play" };
    const later = lumaOf(v);
    const flags: ("blank" | "frozen")[] = [];
    if (looksBlank(first) && looksBlank(later)) flags.push("blank");
    if (looksFrozen(first, later)) flags.push("frozen");
    return { ok: true, flags };
  } catch { return { ok: false, reason: "file would not play" }; } finally { v.pause(); v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}

export async function sha256OfBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function bearer(): Promise<string | null> { return (await supabase.auth.getSession()).data.session?.access_token ?? null; }

export type UploadResult = { ok: true; id: string; status: string; sha256: string } | { ok: false; reason: string };
export async function uploadEvidence(a: { orderId: string; kind: "photo" | "video"; source: CaptureSource; blob: Blob; capturedAt: string; durationMs?: number; flags?: string[] }): Promise<UploadResult> {
  try {
    const token = await bearer();
    if (!token) return { ok: false, reason: "sign_in_required" };
    const res = await fetch("/api/sale-evidence/upload", { method: "POST", body: a.blob, headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "x-order-id": a.orderId, "x-kind": a.kind, "x-source": a.source,
      "x-captured-at": a.capturedAt, "x-duration-ms": a.durationMs != null ? String(Math.round(a.durationMs)) : "", "x-flags": (a.flags ?? []).join(","),
    } });
    return (await res.json()) as UploadResult;
  } catch { return { ok: false, reason: "storage_failed" }; }
}

/** Private evidence for display: fetched with the viewer's own sign-in, never through a public link. */
export async function fetchEvidenceBlob(id: string): Promise<Blob | null> {
  try {
    const token = await bearer();
    if (!token) return null;
    const before = await supabase.auth.getSession();
    const res = await fetch(`/api/sale-evidence/${id}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    const blob = res.ok ? await res.blob() : null;
    const after = await supabase.auth.getSession();
    return before.data.session?.user.id === after.data.session?.user.id ? blob : null;
  } catch { return null; }
}
