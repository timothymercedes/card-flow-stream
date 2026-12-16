import { useAuth } from '@/hooks/useAuth';
import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { useEffect, useRef, useState } from "react";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { Download, FileText, Mic, Pause, Play, RotateCcw, Square, Trash2, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { attachmentKindOf, attachmentObjectName, MAX_VOICE_SECONDS } from "@/lib/messaging";

/** Loads one attachment through the authorization check and exposes it as a temporary in-memory link. */
export function useMessageMedia(messageId: string | null | undefined, scope: "dm" | "live" | "group" | "group-picture", enabled = true, version: string | null = null) {
  const {user}=useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null);
    if (!messageId || !enabled) return;
    let cancelled = false; let made: string | null = null;
    setUrl(null); setFailed(false);
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/message-media/${messageId}?scope=${scope}`, { cache:"no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const latest=await supabase.auth.getSession();
        if (cancelled || latest.data.session?.user.id!==data.session?.user.id) return;
        made = URL.createObjectURL(blob); setUrl(made);
      } catch { if (!cancelled) setFailed(true); }
    })();
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  }, [messageId, scope, enabled, version, user?.id]);
  return { url, failed };
}

/** Uploads into the caller's own private folder under a random name. Returns the stored path. */
export async function uploadMessageFile(folder: string, blob: Blob, mime: string): Promise<string> {
  const path = `${folder}/${attachmentObjectName(mime)}`;
  const { error } = await managedStorageUpload("message-attachments", path, blob, { contentType: mime, label: mime.startsWith("audio/") ? "Voice message" : "Message attachment" });
  if (error) throw new Error(/bucket|not found/i.test(error.message) ? "Attachments turn on after the pending database update is approved." : error.message);
  return path;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function VoicePlayer({ src, duration }: { src: string | null; duration?: number | null }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const total = duration && duration > 0 ? duration : audio.current?.duration && isFinite(audio.current.duration) ? audio.current.duration : 0;
  function toggle() {
    const a = audio.current; if (!a || !src) return;
    if (a.paused) void a.play().catch(() => toast.error("Couldn't play this voice message")); else a.pause();
  }
  function replay() { const a = audio.current; if (!a || !src) return; a.currentTime = 0; void a.play().catch(() => {}); }
  return (
    <div className="flex min-w-[180px] items-center gap-2">
      <audio ref={audio} src={src ?? undefined} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setAt(0); }} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} />
      <button type="button" onClick={toggle} disabled={!src} aria-label={playing ? "Pause voice message" : "Play voice message"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/15 disabled:opacity-50">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="h-1.5 overflow-hidden rounded-full bg-black/15"><div className="h-full bg-current transition-[width]" style={{ width: `${total ? Math.min(100, (at / total) * 100) : 0}%` }} /></div>
        <p className="mt-1 text-[10px] tabular-nums opacity-80">{clock(at)} / {total ? clock(total) : "--:--"}</p>
      </div>
      <button type="button" onClick={replay} disabled={!src} aria-label="Replay voice message" className="shrink-0 rounded-full p-1.5 opacity-80 hover:opacity-100 disabled:opacity-40"><RotateCcw className="h-3.5 w-3.5" /></button>
    </div>
  );
}

export function MessageAttachment({ message, scope = "dm" }: { message: { id: string; kind?: string | null; attachment?: any; _optimistic?: boolean }; scope?: "dm" | "live" | "group" }) {
  const att = message.attachment ?? {};
  const kind = message.kind === "voice" ? "voice" : attachmentKindOf(String(att.mime || "image/jpeg"));
  const { url, failed } = useMessageMedia(message._optimistic ? null : message.id, scope);
  const [open, setOpen] = useState(false);
  const src = message._optimistic ? att._localUrl ?? null : url;
  if (failed) return <p className="text-xs italic opacity-70">Attachment unavailable</p>;
  if (kind === "voice") return <VoicePlayer src={src} duration={Number(att.duration) || null} />;
  if (!src) return <div className="h-32 w-44 animate-pulse rounded-xl bg-black/10" aria-label="Loading attachment" />;
  if (kind === "image") return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block overflow-hidden rounded-xl" aria-label="Open photo">
        <StorageImage src={src} alt={att.name || "Photo"} className="max-h-64 w-auto max-w-full object-cover" loading="lazy" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl border-0 bg-black/90 p-2"><DialogTitle className="sr-only">Photo</DialogTitle><StorageImage src={src} alt={att.name || "Photo"} className="max-h-[85dvh] w-full object-contain" /></DialogContent>
      </Dialog>
    </>
  );
  if (kind === "video") return <StorageVideo src={src} controls playsInline preload="metadata" className="max-h-64 max-w-full rounded-xl" />;
  return (
    <a href={src} download={att.name || "document.pdf"} className="flex items-center gap-2 rounded-xl bg-black/10 px-3 py-2 text-sm">
      <FileText className="h-5 w-5 shrink-0" /><span className="min-w-0 flex-1 truncate">{att.name || "Document"}</span><Download className="h-4 w-4 shrink-0" />
    </a>
  );
}

/** Hold-free recorder: start, see the timer, then send or discard. Stops by itself at the 2-minute limit. */
export function VoiceRecorder({ onSend, onRecordingChange, onBusyChange, disabled }: {
  onSend: (blob: Blob, mime: string, seconds: number) => Promise<void> | void;
  onRecordingChange?: (recording: boolean) => void; onBusyChange?: (busy: boolean) => void; disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "recording" | "review">("idle");
  const [seconds, setSeconds] = useState(0);
  const [clip, setClip] = useState<{ blob: Blob; mime: string; url: string; seconds: number } | null>(null);
  const rec = useRef<MediaRecorder | null>(null); const chunks = useRef<Blob[]>([]);
  const started = useRef(0); const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const notify = useRef(onRecordingChange); notify.current = onRecordingChange;
  const busy = useRef(onBusyChange); busy.current = onBusyChange;
  useEffect(() => { busy.current?.(state !== "idle"); }, [state]);

  function cleanup() {
    if (timer.current) clearInterval(timer.current); timer.current = null;
    rec.current?.stream.getTracks().forEach((t) => t.stop()); rec.current = null;
    notify.current?.(false);
  }
  useEffect(() => () => { cleanup(); }, []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  async function start() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return toast.error("Voice messages aren't supported on this device");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = []; rec.current = r; started.current = Date.now();
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        const type = (r.mimeType || mime || "audio/webm").split(";")[0];
        const blob = new Blob(chunks.current, { type });
        const secs = Math.min(MAX_VOICE_SECONDS, Math.max(1, (Date.now() - started.current) / 1000));
        cleanup();
        if (blob.size < 200) { setState("idle"); return; }
        setClip({ blob, mime: type, url: URL.createObjectURL(blob), seconds: secs }); setState("review");
      };
      r.start(); setSeconds(0); setState("recording"); notify.current?.(true);
      timer.current = setInterval(() => {
        const s = (Date.now() - started.current) / 1000; setSeconds(s);
        if (s >= MAX_VOICE_SECONDS && rec.current?.state === "recording") rec.current.stop();
      }, 250);
    } catch { toast.error("Allow microphone access to record a voice message"); }
  }
  function discard() { if (rec.current?.state === "recording") { rec.current.onstop = null; rec.current.stop(); } cleanup(); setClip(null); setState("idle"); }
  async function send() { if (!clip) return; const c = clip; setClip(null); setState("idle"); await onSend(c.blob, c.mime, c.seconds); }

  if (state === "idle") return (
    <button type="button" onClick={start} disabled={disabled} aria-label="Record voice message" className="rounded-full p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><Mic className="h-4 w-4" /></button>
  );
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-input px-3 py-1.5">
      <button type="button" onClick={discard} aria-label="Discard recording" className="shrink-0 rounded-full p-1.5 text-muted-foreground hover:text-foreground"><Trash2 className="h-4 w-4" /></button>
      {state === "recording" ? (
        <>
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" />
          <span className="flex-1 text-sm tabular-nums">Recording {clock(seconds)} <span className="text-xs text-muted-foreground">/ {clock(MAX_VOICE_SECONDS)}</span></span>
          <button type="button" onClick={() => rec.current?.stop()} aria-label="Stop recording" className="shrink-0 rounded-full bg-primary p-2 text-primary-foreground"><Square className="h-3.5 w-3.5" /></button>
        </>
      ) : (
        <>
          <div className="min-w-0 flex-1"><VoicePlayer src={clip?.url ?? null} duration={clip?.seconds} /></div>
          <button type="button" onClick={send} aria-label="Send voice message" className="shrink-0 rounded-full bg-primary p-2 text-primary-foreground"><Send className="h-3.5 w-3.5" /></button>
        </>
      )}
    </div>
  );
}
