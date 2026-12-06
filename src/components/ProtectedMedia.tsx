import { useEffect, useState, type ImgHTMLAttributes, type VideoHTMLAttributes, type Ref } from "react";
import { useAuth } from "@/hooks/useAuth";
import { fetchProtectedMedia, takePreloadedMedia } from "@/lib/protectedMedia";

export type ProtectedMediaStatus = "loading" | "ready" | "error";
/** Loads protected media and reports whether it is still loading, ready or failed, with a way to try again. */
export function useProtectedMediaState(src: string) {
  const { session } = useAuth();
  const identity = session?.user.id ?? "guest";
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ src: string; identity: string; url?: string; failed?: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let blob: string | null = null;
    setState(null);
    if (!src.startsWith("/api/secure-media?")) { setState({ src, identity, failed: true }); return; }
    void takePreloadedMedia(src, identity).then((ready) => ready ?? fetchProtectedMedia(src, controller.signal)).then((url) => {
      if (controller.signal.aborted) { URL.revokeObjectURL(url); return; }
      blob = url; setState({ src, identity, url });
    }).catch(() => { if (!controller.signal.aborted) setState({ src, identity, failed: true }); });
    return () => { controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [src, identity, attempt]);
  const current = state?.src === src && state.identity === identity ? state : null;
  const status: ProtectedMediaStatus = current?.url ? "ready" : current?.failed ? "error" : "loading";
  return { url: current?.url, status, retry: () => setAttempt((n) => n + 1) };
}
export function useProtectedMedia(src: string) {
  return useProtectedMediaState(src).url;
}
export function ProtectedImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const url = useProtectedMedia(src);
  return url ? <img {...props} src={url} /> : <span className={props.className} aria-hidden />;
}
export function ProtectedVideo({ src, ref, ...props }: VideoHTMLAttributes<HTMLVideoElement> & { src: string; ref?: Ref<HTMLVideoElement> }) {
  const url = useProtectedMedia(src);
  return url ? <video {...props} ref={ref} src={url} /> : <span className={props.className} aria-hidden />;
}