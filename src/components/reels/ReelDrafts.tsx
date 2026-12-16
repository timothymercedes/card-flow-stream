import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Eye, Loader2, Pencil, Plus, Trash2, Video } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uploadStatusText } from "@/components/UploadManager";
import { isActive, type UploadTask } from "@/lib/uploadManager";
import { REEL_RATINGS, composeReelCaption, parseHashtags } from "@/lib/reelCreator";
import { reelCategoryLabel } from "@/lib/reelCategories";
import type { ReelDraftRecord } from "@/lib/reelDrafts";

export function useObjectUrl(blob: Blob | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const next = URL.createObjectURL(blob); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
export const reelClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
export const savedAt = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const draftCaption = (d: ReelDraftRecord) => composeReelCaption({ caption: d.caption, hashtags: parseHashtags(d.tags), categories: d.categories });

function Row({ draft, current, task, onResume, onPreview, onPublish, onDelete }: { draft: ReelDraftRecord; current: boolean; task: UploadTask | undefined; onResume: () => void; onPreview: () => void; onPublish: () => void; onDelete: () => void }) {
  const thumb = useObjectUrl(draft.poster);
  const busy = !!task && isActive(task.status);
  const title = draft.caption.trim().split("\n")[0] || (draft.tags.trim() ? draft.tags.trim() : "Untitled Reel");
  const action = "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-bold disabled:opacity-40";
  return (
    <li data-testid="reel-draft" className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl bg-card p-3 ring-1 ring-border">
      <div className="relative aspect-[9/16] w-16 overflow-hidden rounded-lg bg-muted">
        {thumb ? <StorageImage src={thumb} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-muted-foreground"><Video className="h-5 w-5" /></span>}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-black">{title}{current && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">Open now</span>}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Saved {savedAt(draft.updatedAt)}{draft.video ? ` · ${(draft.video.size / 1024 / 1024).toFixed(1)} MB` : " · No video yet"}{draft.seconds ? ` · ${reelClock(draft.seconds)}` : ""}</p>
        {task && busy && <p role="status" className="mt-1 flex items-center gap-1.5 text-xs font-bold text-primary"><Loader2 className="h-3.5 w-3.5 animate-spin" />Publishing: {uploadStatusText(task)}</p>}
        {task?.status === "failed" && <p role="alert" className="mt-1 flex items-start gap-1.5 text-xs font-semibold text-destructive"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>Not published: {(task.error || "the upload could not be finished").replace(/[.!\s]+$/, "")}. Your draft is safe.</span></p>}
        <div className="mt-1.5 flex flex-wrap gap-1">
          <button type="button" disabled={busy} onClick={onResume} className={`${action} bg-muted`}><Pencil className="h-4 w-4" />Resume</button>
          <button type="button" disabled={!draft.video} onClick={onPreview} className={`${action} bg-muted`}><Eye className="h-4 w-4" />Preview</button>
          <button type="button" disabled={busy || !draft.video} onClick={onPublish} className={`${action} bg-primary text-primary-foreground`}><Check className="h-4 w-4" />Publish</button>
          <button type="button" disabled={busy} onClick={onDelete} aria-label="Delete draft" className={`${action} text-destructive`}><Trash2 className="h-4 w-4" />Delete</button>
        </div>
      </div>
    </li>
  );
}

function PreviewVideo({ draft }: { draft: ReelDraftRecord }) {
  const url = useObjectUrl(draft.video);
  const caption = draftCaption(draft);
  return (
    <div className="space-y-3">
      <div className="mx-auto aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-2xl bg-muted">{url && <StorageVideo src={url} controls playsInline loop className="h-full w-full object-contain" />}</div>
      <p className="whitespace-pre-wrap break-words text-sm">{caption || <span className="text-muted-foreground">No caption yet</span>}</p>
      <p className="text-xs text-muted-foreground">{REEL_RATINGS.find((r) => r.key === draft.rating)?.label ?? "No rating chosen"} · {draft.categories.map(reelCategoryLabel).join(", ") || "No category"}</p>
    </div>
  );
}

/** My Drafts: every Reel this member has started on this device. Only they can see them; nothing here is published. */
export function ReelDraftsPanel({ drafts, currentId, tasks, onResume, onPublish, onDelete, onNew }: {
  drafts: ReelDraftRecord[]; currentId: string | null; tasks: Map<string, UploadTask>;
  onResume: (id: string) => void; onPublish: (draft: ReelDraftRecord) => void; onDelete: (id: string) => Promise<void> | void; onNew: () => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const shown = drafts.find((d) => d.id === preview) ?? null;
  return (
    <section aria-label="My Drafts" data-testid="reel-drafts" className="mt-4 rounded-2xl bg-muted/50 p-3 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-black">My Drafts <span className="text-sm font-semibold text-muted-foreground">{drafts.length || ""}</span></h2>
        <button type="button" onClick={onNew} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-card px-4 text-sm font-bold ring-1 ring-border"><Plus className="h-4 w-4" />New Reel</button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Drafts are saved on this device and only you can see them. They are not posted until you publish.</p>
      {drafts.length === 0
        ? <p className="mt-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No drafts yet. Anything you start here is saved by itself.</p>
        : <ul className="mt-3 grid gap-2 md:grid-cols-2">{drafts.map((d) => <Row key={d.id} draft={d} current={d.id === currentId} task={tasks.get(d.id)} onResume={() => onResume(d.id)} onPreview={() => setPreview(d.id)} onPublish={() => onPublish(d)} onDelete={() => setRemoving(d.id)} />)}</ul>}
      <Dialog open={!!shown} onOpenChange={(o) => { if (!o) setPreview(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>Draft preview</DialogTitle><DialogDescription>This is how your Reel will look. Only you can see it.</DialogDescription></DialogHeader>
          {shown && <PreviewVideo draft={shown} />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete this draft?</AlertDialogTitle><AlertDialogDescription>The video and everything you entered for it are removed from this device. This can't be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep draft</AlertDialogCancel><AlertDialogAction onClick={() => { const id = removing; setRemoving(null); if (id) void onDelete(id); }}>Delete draft</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
