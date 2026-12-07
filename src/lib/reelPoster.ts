// Makes one small preview picture from a chosen video, in the browser. It is shown in My Drafts and sent
// with Publish for the automatic content check. Null when this device cannot decode the video.
export type ReelPoster = { blob: Blob; seconds: number | null };
const MAX_EDGE = 480;

export function makeReelPoster(video: Blob, timeoutMs = 10_000): Promise<ReelPoster | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(video), el = document.createElement("video");
    let settled = false;
    const finish = (value: ReelPoster | null) => { if (settled) return; settled = true; clearTimeout(timer); el.removeAttribute("src"); el.load(); URL.revokeObjectURL(url); resolve(value); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    el.muted = true; el.playsInline = true; el.preload = "auto";
    el.onerror = () => finish(null);
    el.onloadeddata = () => { const end = Number.isFinite(el.duration) ? el.duration : 0; try { el.currentTime = Math.min(0.5, end / 2); } catch { finish(null); } };
    el.onseeked = () => {
      const w = el.videoWidth, h = el.videoHeight;
      if (!w || !h) { finish(null); return; }
      const scale = Math.min(1, MAX_EDGE / Math.max(w, h)), canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) { finish(null); return; }
      try { ctx.drawImage(el, 0, 0, canvas.width, canvas.height); } catch { finish(null); return; }
      canvas.toBlob((blob) => finish(blob ? { blob, seconds: Number.isFinite(el.duration) ? el.duration : null } : null), "image/jpeg", 0.8);
    };
    el.src = url;
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error ?? new Error("Unreadable")); reader.readAsDataURL(blob); });
}
