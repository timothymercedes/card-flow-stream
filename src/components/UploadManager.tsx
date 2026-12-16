import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Check, ChevronDown, Loader2, RotateCcw, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { useLocation } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { uploads, UPLOAD_FINISHED_EVENT } from "@/lib/uploads";
import { registerUploadHandlers } from "@/lib/uploadTasks";
import { isActive, type UploadTask } from "@/lib/uploadManager";

const NONE: UploadTask[] = [];
let registered = false;

export function uploadStatusText(t: UploadTask): string {
  const pct = `${Math.round(t.progress * 100)}%`;
  switch (t.status) {
    case "queued": return "Waiting to start";
    case "preparing": return "Preparing";
    case "uploading": return `Uploading ${pct}`;
    case "saving": return "Saving";
    case "waiting": return t.error || "Waiting";
    case "completed": return t.message || "Finished";
    case "failed": return t.error || "Could not be uploaded";
    case "cancelled": return "Cancelled";
  }
}
function systemNotice(body: string) {
  // Only when the member already allowed notifications and is looking at another tab or app.
  try { if (document.hidden && "Notification" in window && Notification.permission === "granted") new Notification("PullBid Live", { body }); } catch { /* not supported here */ }
}

/** Mounted once at the root: runs the upload queue for the signed-in member and shows its status everywhere. */
export function UploadManager() {
  const { session } = useAuth();
  const memberId = session?.user.id ?? null;
  const tasks = useSyncExternalStore(uploads.subscribe, uploads.getTasks, () => NONE);
  const [open, setOpen] = useState(false);
  const resumed = useRef(0);

  useEffect(() => {
    if (!registered) { registerUploadHandlers(); registered = true; }
    if (memberId) void uploads.start(memberId); else uploads.stop();
  }, [memberId]);

  useEffect(() => uploads.onEvent(({ type, task }) => {
    if (type === "resumed") {
      if (!resumed.current++) setTimeout(() => { const n = resumed.current; resumed.current = 0; toast.info(n > 1 ? `Continuing ${n} unfinished uploads` : `Continuing your unfinished upload: ${task.label}`); }, 50);
      return;
    }
    if (type === "completed") window.dispatchEvent(new CustomEvent(UPLOAD_FINISHED_EVENT, { detail: { kind: task.kind } }));
    if (task.quiet) { setTimeout(() => uploads.dismiss(task.id), type === "failed" ? 0 : 1500); return; }
    if (type === "completed") {
      const text = task.message || `${task.label} finished uploading.`;
      toast.success(text); systemNotice(text);
      setTimeout(() => uploads.dismiss(task.id), 12_000);
    } else if (type === "failed") {
      const text = `${task.label} could not be uploaded.`;
      toast.error(text, { description: task.error ?? undefined, duration: 12_000, action: { label: "Retry", onClick: () => uploads.retry(task.id) } });
      systemNotice(`${text} Open PullBid Live to retry.`);
    } else uploads.dismiss(task.id);
  }), []);

  // On phones the Reel buttons sit bottom-right, so on the Reels page the upload status moves to the top-right of the video.
  const onReels = useLocation({ select: (l) => l.pathname === "/reels" });
  // A file this device could not keep is lost if the page closes, so say so before leaving.
  const fragile = tasks.some((t) => isActive(t.status) && !t.persisted);
  useEffect(() => {
    if (!fragile) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [fragile]);

  if (!tasks.length) return null;
  const active = tasks.filter((t) => isActive(t.status)), failed = tasks.filter((t) => t.status === "failed");
  const overall = active.length ? Math.round((active.reduce((sum, t) => sum + t.progress, 0) / active.length) * 100) : 100;
  const summary = active.length ? `Uploading ${active.length} · ${overall}%` : failed.length ? `${failed.length} upload${failed.length > 1 ? "s" : ""} need${failed.length > 1 ? "" : "s"} attention` : "Uploads finished";

  return (
    <div className={`fixed right-3 z-[210] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 lg:bottom-4 ${onReels ? "max-lg:top-48" : "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"}`} data-upload-manager>
      {open && (
        <section aria-label="Uploads" className="w-[22rem] max-w-full overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <header className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
            <h2 className="text-sm font-black">Uploads</h2>
            <div className="flex items-center gap-1">
              {tasks.some((t) => t.status === "completed") && <button type="button" onClick={() => uploads.clearFinished()} className="min-h-11 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:text-foreground">Clear finished</button>}
              <button type="button" aria-label="Hide uploads" onClick={() => setOpen(false)} className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"><ChevronDown className="h-5 w-5" /></button>
            </div>
          </header>
          <ul className="max-h-[50dvh] divide-y divide-border/60 overflow-y-auto">
            {tasks.map((t) => (
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5" data-upload-status={t.status}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{t.label}</p>
                  {t.fileName && <p className="truncate text-xs text-muted-foreground">{t.fileName}</p>}
                  <p role="status" className={`mt-0.5 text-xs ${t.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{uploadStatusText(t)}</p>
                  {isActive(t.status) && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${t.label} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(t.progress * 100)}>
                      <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round(t.progress * 100)}%` }} />
                    </div>
                  )}
                  {isActive(t.status) && !t.persisted && <p className="mt-1 text-[11px] text-muted-foreground">Keep PullBid Live open until this finishes.</p>}
                </div>
                <div className="flex shrink-0 items-center">
                  {t.status === "failed" && <button type="button" aria-label={`Retry ${t.label}`} onClick={() => uploads.retry(t.id)} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-primary hover:bg-muted"><RotateCcw className="h-4 w-4" /></button>}
                  {isActive(t.status)
                    ? <button type="button" aria-label={`Cancel ${t.label}`} onClick={() => uploads.cancel(t.id)} className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"><X className="h-4 w-4" /></button>
                    : <button type="button" aria-label={`Remove ${t.label} from the list`} onClick={() => uploads.dismiss(t.id)} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">{t.status === "completed" ? <Check className="h-4 w-4 text-primary" /> : <X className="h-4 w-4" />}</button>}
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-border/70 px-3 py-2 text-[11px] leading-snug text-muted-foreground">Uploads keep going while you browse PullBid Live. If the app or tab is closed, unfinished uploads continue the next time you open it on this device.</p>
        </section>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`${summary}. ${open ? "Hide" : "Show"} uploads`}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-bold shadow-xl">
        {active.length ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : failed.length ? <AlertTriangle className="h-4 w-4 text-destructive" /> : <UploadCloud className="h-4 w-4 text-primary" />}
        <span className="truncate">{summary}</span>
      </button>
    </div>
  );
}
