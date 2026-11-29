import { useEffect, useState, type ImgHTMLAttributes, type VideoHTMLAttributes, type Ref } from "react";
import { useAuth } from "@/hooks/useAuth";
import { fetchProtectedMedia } from "@/lib/protectedMedia";

export function useProtectedMedia(src: string) {
  const { session } = useAuth();
  const identity = session?.user.id ?? "guest";
  const [state, setState] = useState<{ src: string; identity: string; url: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let blob: string | null = null;
    setState(null);
    if (!src.startsWith("/api/secure-media?")) return;
    void fetchProtectedMedia(src, controller.signal).then((url) => {
      if (controller.signal.aborted) { URL.revokeObjectURL(url); return; }
      blob = url; setState({ src, identity, url });
    }).catch(() => { if (!controller.signal.aborted) setState(null); });
    return () => { controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [src, identity]);
  return state?.src === src && state.identity === identity ? state.url : undefined;
}
export function ProtectedImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const url = useProtectedMedia(src);
  return url ? <img {...props} src={url} /> : <span className={props.className} aria-hidden />;
}
export function ProtectedVideo({ src, ref, ...props }: VideoHTMLAttributes<HTMLVideoElement> & { src: string; ref?: Ref<HTMLVideoElement> }) {
  const url = useProtectedMedia(src);
  return url ? <video {...props} ref={ref} src={url} /> : <span className={props.className} aria-hidden />;
}