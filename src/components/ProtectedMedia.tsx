import { useEffect, useRef, useState, type ImgHTMLAttributes, type VideoHTMLAttributes, type Ref } from "react";
import { useNearViewport } from "@/hooks/useNearViewport";
import { useAuth } from "@/hooks/useAuth";
import { fetchProtectedMedia, takePreloadedMedia } from "@/lib/protectedMedia";

export type ProtectedMediaStatus = "loading" | "ready" | "error";
/** Loads protected media and reports whether it is still loading, ready or failed, with a way to try again. */
export function useProtectedMediaState(src: string, enabled = true) {
  const { session } = useAuth();
  const identity = session?.user.id ?? "guest";
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ src: string; identity: string; url?: string; failed?: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let blob: string | null = null;
    setState(null);
    if (!enabled) return;
    if (!src.startsWith("/api/secure-media?") && !src.startsWith("/api/storage-media?")) { setState({ src, identity, failed: true }); return; }
    void takePreloadedMedia(src, identity).then((ready) => ready ?? fetchProtectedMedia(src, controller.signal)).then((url) => {
      if (controller.signal.aborted) { URL.revokeObjectURL(url); return; }
      blob = url; setState({ src, identity, url });
    }).catch(() => { if (!controller.signal.aborted) setState({ src, identity, failed: true }); });
    return () => { controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [src, identity, attempt, enabled]);
  const current = state?.src === src && state.identity === identity ? state : null;
  const status: ProtectedMediaStatus = current?.url ? "ready" : current?.failed ? "error" : "loading";
  return { url: current?.url, status, retry: () => setAttempt((n) => n + 1) };
}
export function useProtectedMedia(src: string, enabled = true) {
  return useProtectedMediaState(src, enabled).url;
}
export function ProtectedImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // Grids hold many protected pictures; each is fetched (with its own permission check) only as it nears the screen.
  const holder = useRef<HTMLSpanElement>(null);
  const url = useProtectedMedia(src, useNearViewport(holder));
  return url ? <img decoding="async" {...props} src={url} /> : <span ref={holder} className={props.className} aria-hidden />;
}
export function ProtectedVideo({ src, ref, ...props }: VideoHTMLAttributes<HTMLVideoElement> & { src: string; ref?: Ref<HTMLVideoElement> }) {
  const holder = useRef<HTMLSpanElement>(null);
  const url = useProtectedMedia(src, useNearViewport(holder));
  return url ? <video {...props} ref={ref} src={url} /> : <span ref={holder} className={props.className} aria-hidden />;
}