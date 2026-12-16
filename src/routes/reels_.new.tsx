import { StorageVideo } from '@/components/StorageMedia';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Camera, Check, CloudOff, FolderOpen, Info, Loader2, Trash2, Video } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ReelDraftsPanel, reelClock, savedAt, useObjectUrl } from "@/components/reels/ReelDrafts";
import { useAuth } from "@/hooks/useAuth";
import { useReelDrafts, type ReelSaveState } from "@/hooks/useReelDrafts";
import { getReelProfileAudience } from "@/lib/reelPublish.functions";
import { REEL_CAPTION_MAX, REEL_MAX_CATEGORIES, REEL_RATINGS, composeReelCaption, effectiveReelAudience, parseHashtags, reelDraft, reelDraftProblems, reelExtension, reelFileProblem } from "@/lib/reelCreator";
import { REEL_CATEGORY_GROUPS, reelCategoryLabel } from "@/lib/reelCategories";
import { captionParts } from "@/lib/reels";
import { makeReelPoster } from "@/lib/reelPoster";
import type { ReelDraftRecord } from "@/lib/reelDrafts";
import { queueReel } from "@/lib/uploadTasks";
import { uploads } from "@/lib/uploads";
import { isActive, type UploadTask } from "@/lib/uploadManager";

export const Route = createFileRoute("/reels_/new")({
  component: NewReelPage,
  head: () => ({ meta: [{ title: "Add Reel — PullBid Live" }, { name: "description", content: "Make and publish a PullBid Live Reel. Your work is saved as a draft by itself while you create." }, { property: "og:title", content: "Add Reel — PullBid Live" }, { property: "og:description", content: "Make and publish a Reel on PullBid Live." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

const AUDIENCES = [
  { key: "public", label: "Everyone" },
  { key: "followers", label: "Followers" },
  { key: "friends", label: "Close friends" },
  { key: "only_me", label: "Only me" },
] as const;
const STEPS = ["Video", "Details", "Preview"] as const;
const NO_TASKS: UploadTask[] = [];
const fileOf = (d: ReelDraftRecord) => (d.video ? { type: d.video.type, size: d.video.size } : null);
const fieldsOf = (d: ReelDraftRecord) => ({ caption: d.caption, hashtags: parseHashtags(d.tags), categories: d.categories, rating: d.rating });

function SaveStatus({ save, onRetry }: { save: ReelSaveState; onRetry: () => void }) {
  if (save.status === "idle") return null;
  return (
    <p role="status" data-testid="reel-save-status" className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${save.status === "failed" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>
      {save.status === "saving" && <><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving</>}
      {save.status === "saved" && <><Check className="h-3.5 w-3.5 text-primary" />Saved{save.at ? ` ${savedAt(save.at)}` : ""}</>}
      {save.status === "failed" && <><AlertTriangle className="h-3.5 w-3.5" />Save failed<button type="button" onClick={onRetry} className="ml-1 underline">Try again</button></>}
    </p>
  );
}

function NewReelPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { draft, drafts, save, set, flush, startNew, open: openDraft, remove, available } = useReelDrafts(user?.id ?? null);
  const tasks = useSyncExternalStore(uploads.subscribe, uploads.getTasks, () => NO_TASKS);
  const reelTasks = useMemo(() => new Map(tasks.flatMap((t) => (t.kind === "reel" && t.dedupeKey ? [[t.dedupeKey.slice(5), t] as const] : []))), [tasks]);
  const profile = useQuery({ queryKey: ["reel-profile-audience", user?.id], enabled: !!user, queryFn: useServerFn(getReelProfileAudience), staleTime: 60_000, retry: false });
  const url = useObjectUrl(draft?.video);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [touch, setTouch] = useState(false);
  const [online, setOnline] = useState(true);
  const [showDrafts, setShowDrafts] = useState(false);
  const library = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const framed = useRef(new WeakSet<Blob>());

  useEffect(() => {
    setTouch(window.matchMedia("(pointer: coarse)").matches); setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  useEffect(() => { setSeconds(null); setFileError(null); }, [draft?.id, draft?.video]);
  // One preview picture per chosen video, for My Drafts and the automatic content check.
  useEffect(() => {
    const d = draft; if (!d?.video || d.poster || framed.current.has(d.video)) return;
    const video = d.video; framed.current.add(video);
    void makeReelPoster(video).then((made) => { if (made) set({ poster: made.blob, seconds: made.seconds }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id, draft?.video]);

  const hashtags = useMemo(() => parseHashtags(draft?.tags ?? ""), [draft?.tags]);
  const problems = draft ? reelDraftProblems(fieldsOf(draft), fileOf(draft)) : [];
  const caption = draft ? composeReelCaption({ caption: draft.caption, hashtags, categories: draft.categories }) : "";
  const length = draft?.seconds ?? seconds;
  const reach = draft && profile.data?.audience ? effectiveReelAudience(draft.audience, profile.data.audience) : null;

  function choose(list: FileList | null) {
    const file = list?.[0]; if (!file) return;
    const problem = reelFileProblem(file);
    if (problem) { setFileError(problem); return; }
    setFileError(null); set({ video: file, videoName: file.name, poster: null, seconds: null });
  }
  function toggleCategory(key: string) {
    if (!draft) return;
    if (draft.categories.includes(key)) set({ categories: draft.categories.filter((k) => k !== key) });
    else if (draft.categories.length < REEL_MAX_CATEGORIES) set({ categories: [...draft.categories, key] });
  }
  /** Sends one draft to be published. True when the upload was started (or is already running). */
  function send(d: ReelDraftRecord): boolean {
    if (!user || !d.video) return false;
    const running = reelTasks.get(d.id);
    if (running && isActive(running.status)) { toast("This Reel is already uploading."); return true; }
    const extension = reelExtension(d.video.type);
    const parsed = reelDraft.safeParse({ ...fieldsOf(d), audience: d.audience, allow_comments: d.comments });
    if (!extension || !parsed.success || reelDraftProblems(fieldsOf(d), fileOf(d)).length) return false;
    queueReel({ userId: user.id, draftId: d.id, video: d.video, videoName: d.videoName, poster: d.poster, draft: parsed.data, extension });
    toast(navigator.onLine ? "Your Reel is uploading. You can keep browsing." : "You're offline. Your Reel will upload when the connection is back.");
    return true;
  }
  async function publish() {
    if (!draft || problems.length) return;
    await flush();
    if (!send(draft)) { toast.error("Some details need another look before publishing."); return; }
    // The draft stays in My Drafts until the Reel is really published; a failure keeps it there for another try.
    await startNew();
    void navigate({ to: "/reels" });
  }
  async function publishFromList(d: ReelDraftRecord) {
    if (send(d)) return;
    if (await openDraft(d.id)) { set({ step: d.video ? 2 : 0 }); setShowDrafts(false); toast("Finish these details, then publish."); }
  }
  async function resume(id: string) { if (await openDraft(id)) { setShowDrafts(false); window.scrollTo({ top: 0 }); } }

  if (!loading && !user) return (
    <AppShell><div className="mx-auto max-w-md px-4 py-16 text-center"><Video className="mx-auto h-10 w-10 text-primary" /><h1 className="mt-3 text-2xl font-black">Add Reel</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to post a video.</p>
      <Link to="/auth" search={{ returnTo: "/reels/new" }} className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-black text-primary-foreground">Sign in</Link></div></AppShell>
  );

  const chip = (on: boolean) => `min-h-11 rounded-full px-4 text-sm font-bold ring-1 ${on ? "bg-primary text-primary-foreground ring-primary" : "bg-muted text-muted-foreground ring-border hover:text-foreground"}`;
  if (loading || !draft) return <AppShell><div role="status" aria-label="Loading your Reel" className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div></AppShell>;
  const stage = (
    <div className="mx-auto w-full max-w-[280px]">
      <div className="relative aspect-[9/16] overflow-hidden rounded-2xl bg-muted ring-1 ring-border">
        {url ? <StorageVideo key={url} data-testid="reel-preview" src={url} controls playsInline loop className="h-full w-full object-contain" onLoadedMetadata={(e) => setSeconds(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)} onError={() => setFileError("This video can't be played on this device. Choose another one, or try it on a different device.")} />
          : <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground"><Video className="h-8 w-8" />Your video shows here</div>}
      </div>
      {draft.video && <p className="mt-2 truncate text-center text-xs text-muted-foreground">{draft.videoName ?? "Video"} · {(draft.video.size / 1024 / 1024).toFixed(1)} MB{length ? ` · ${reelClock(length)}` : ""}</p>}
    </div>
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl px-4 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-2xl font-black"><Video className="h-6 w-6 text-primary" />Add Reel</h1>
          <div className="flex flex-wrap items-center gap-2">
            <SaveStatus save={save} onRetry={() => void flush()} />
            <button type="button" aria-expanded={showDrafts} onClick={() => setShowDrafts((v) => !v)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-muted px-4 text-sm font-bold"><FolderOpen className="h-4 w-4" />My Drafts{drafts.length ? ` (${drafts.length})` : ""}</button>
          </div>
        </div>
        {save.status === "failed" && <p role="alert" className="mt-3 flex gap-2 rounded-2xl bg-destructive/10 p-3 text-sm font-semibold text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{save.error} Your work is still here; keep this page open while we try again.</span></p>}
        {!available && <p role="status" className="mt-3 flex gap-2 rounded-2xl bg-muted p-3 text-sm ring-1 ring-border"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>This browser can't keep drafts (private browsing does this). Keep this page open until you publish.</span></p>}
        {!online && <p role="status" className="mt-3 flex gap-2 rounded-2xl bg-muted p-3 text-sm ring-1 ring-border"><CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong>You're offline.</strong> Your draft is saved on this device. You can keep working, and publishing continues when the connection is back.</span></p>}
        {showDrafts && <ReelDraftsPanel drafts={drafts} currentId={draft.id} tasks={reelTasks} onResume={(id) => void resume(id)} onPublish={(d) => void publishFromList(d)} onDelete={(id) => remove(id).then(() => { toast("Draft deleted."); })} onNew={() => { void startNew().then(() => setShowDrafts(false)); }} />}
        <ol aria-label="Steps" className="mt-3 grid grid-cols-3 gap-2">
          {STEPS.map((label, i) => (
            <li key={label}><button type="button" aria-current={draft.step === i ? "step" : undefined} disabled={i > 0 && !draft.video} onClick={() => set({ step: i })}
              className={`flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-bold disabled:opacity-40 ${draft.step === i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
              <span className="text-xs opacity-70">{i + 1}</span>{label}</button></li>
          ))}
        </ol>

        <div className="mt-5 grid gap-6 md:grid-cols-[280px_minmax(0,1fr)]">
          <div className={draft.step === 1 ? "hidden md:block" : ""}>{stage}</div>

          <div className="min-w-0">
            {draft.step === 0 && (
              <section aria-label="Choose a video" className="space-y-3">
                <input ref={library} type="file" accept="video/mp4,video/webm,video/quicktime,.mov" className="sr-only" aria-label="Choose a video from this device" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
                <input ref={camera} type="file" accept="video/*" capture="user" className="sr-only" aria-label="Record a video" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
                <button type="button" onClick={() => library.current?.click()} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-card px-4 text-left font-bold ring-1 ring-border hover:ring-primary"><FolderOpen className="h-5 w-5 text-primary" />{draft.video ? "Choose a different video" : "Choose a video"}</button>
                {touch && <button type="button" onClick={() => camera.current?.click()} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-card px-4 text-left font-bold ring-1 ring-border hover:ring-primary"><Camera className="h-5 w-5 text-primary" />Record with camera</button>}
                {draft.video && <button type="button" onClick={() => set({ video: null, videoName: null, poster: null, seconds: null, step: 0 })} className="flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-destructive"><Trash2 className="h-4 w-4" />Remove video</button>}
                {fileError && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">{fileError}</p>}
                <p className="text-xs text-muted-foreground">MP4, MOV or WebM, up to 20 MB. Upright (9:16) videos fill the screen best.</p>
                <button type="button" disabled={!draft.video} onClick={() => set({ step: 1 })} className="min-h-11 w-full rounded-full bg-primary px-6 text-sm font-black text-primary-foreground disabled:opacity-40 sm:w-auto">Next: details</button>
              </section>
            )}

            {draft.step === 1 && (
              <section aria-label="Reel details" className="space-y-5">
                <label className="block"><span className="text-sm font-black">Caption</span>
                  <textarea value={draft.caption} maxLength={REEL_CAPTION_MAX} rows={3} onChange={(e) => set({ caption: e.target.value }, true)} placeholder="Say something about your video" className="mt-1.5 w-full rounded-xl bg-card p-3 text-base ring-1 ring-border focus:ring-primary focus-visible:outline-hidden" />
                  <span className="text-xs text-muted-foreground">{draft.caption.length}/{REEL_CAPTION_MAX}</span></label>
                <label className="block"><span className="text-sm font-black">Hashtags</span>
                  <input value={draft.tags} onChange={(e) => set({ tags: e.target.value }, true)} placeholder="#pulls #unboxing" autoCapitalize="none" className="mt-1.5 min-h-11 w-full rounded-xl bg-card px-3 text-base ring-1 ring-border focus:ring-primary focus-visible:outline-hidden" />
                  <span className="text-xs text-muted-foreground">{hashtags.length ? hashtags.map((t) => `#${t}`).join(" ") : "Up to 10, separated by spaces."}</span></label>

                <fieldset><legend className="text-sm font-black">Content rating <span className="font-semibold text-destructive">(required)</span></legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {REEL_RATINGS.map((r) => (
                      <label key={r.key} className={`flex cursor-pointer gap-3 rounded-2xl p-3 ring-1 ${draft.rating === r.key ? "bg-primary/10 ring-primary" : "bg-card ring-border"}`}>
                        <input type="radio" name="rating" value={r.key} checked={draft.rating === r.key} onChange={() => set({ rating: r.key })} className="mt-1 h-4 w-4 accent-primary" />
                        <span className="min-w-0"><span className="block text-sm font-black">{r.label} · {r.title}</span><span className="block text-xs text-muted-foreground">{r.rules}</span></span>
                      </label>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">An R rating never allows content that breaks PullBid Live's rules.</p>
                </fieldset>

                <fieldset><legend className="text-sm font-black">Categories <span className="font-semibold text-muted-foreground">({draft.categories.length}/{REEL_MAX_CATEGORIES})</span></legend>
                  <div className="mt-2 space-y-3">
                    {REEL_CATEGORY_GROUPS.map((g) => (
                      <div key={g.key}><p className="mb-1.5 text-xs font-bold text-muted-foreground">{g.label}</p>
                        <div className="flex flex-wrap gap-2">{g.categories.map((c) => { const on = draft.categories.includes(c.key); return <button key={c.key} type="button" aria-pressed={on} disabled={!on && draft.categories.length >= REEL_MAX_CATEGORIES} onClick={() => toggleCategory(c.key)} className={`${chip(on)} disabled:opacity-40`}>{c.label}</button>; })}</div></div>
                    ))}
                    <div><p className="mb-1.5 text-xs font-bold text-muted-foreground">Other</p><button type="button" aria-pressed={draft.categories.includes("other")} disabled={!draft.categories.includes("other") && draft.categories.length >= REEL_MAX_CATEGORIES} onClick={() => toggleCategory("other")} className={`${chip(draft.categories.includes("other"))} disabled:opacity-40`}>Other</button></div>
                  </div>
                </fieldset>

                <fieldset><legend className="text-sm font-black">Who can watch</legend>
                  <div className="mt-2 flex flex-wrap gap-2">{AUDIENCES.map((a) => <button key={a.key} type="button" aria-pressed={draft.audience === a.key} onClick={() => set({ audience: a.key })} className={chip(draft.audience === a.key)}>{a.label}</button>)}</div>
                  {reach && reach !== draft.audience && <p role="status" className="mt-2 flex gap-2 rounded-xl bg-muted p-3 text-xs ring-1 ring-border"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>Your profile is set to <strong>{AUDIENCES.find((a) => a.key === profile.data?.audience)?.label}</strong>, so this Reel will reach <strong>{AUDIENCES.find((a) => a.key === reach)?.label}</strong>. To share it more widely, change who can see your profile.</span></p>}
                </fieldset>
                <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-card px-4 ring-1 ring-border"><span className="text-sm font-bold">Allow comments</span>
                  <input type="checkbox" role="switch" checked={draft.comments} onChange={(e) => set({ comments: e.target.checked })} className="h-5 w-5 accent-primary" /></label>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => set({ step: 0 })} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Back to video</button>
                  <button type="button" onClick={() => set({ step: 2 })} className="min-h-11 rounded-full bg-primary px-6 text-sm font-black text-primary-foreground">Next: preview</button>
                </div>
              </section>
            )}

            {draft.step === 2 && (
              <section aria-label="Preview and publish" className="space-y-4">
                <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
                  <p data-testid="reel-caption-preview" className="whitespace-pre-wrap break-words text-sm">{caption ? captionParts(caption).map((p, i) => p.tag ? <span key={i} className="font-bold text-primary">{p.text}</span> : <span key={i}>{p.text}</span>) : <span className="text-muted-foreground">No caption yet</span>}</p>
                  <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                    <dt className="text-muted-foreground">Rating</dt><dd className="font-bold">{REEL_RATINGS.find((r) => r.key === draft.rating)?.label ?? "Not chosen"}</dd>
                    <dt className="text-muted-foreground">Categories</dt><dd className="font-bold">{draft.categories.map(reelCategoryLabel).join(", ") || "None"}</dd>
                    <dt className="text-muted-foreground">Who can watch</dt><dd className="font-bold">{AUDIENCES.find((a) => a.key === draft.audience)?.label}</dd>
                    <dt className="text-muted-foreground">Comments</dt><dd className="font-bold">{draft.comments ? "On" : "Off"}</dd>
                  </dl>
                </div>
                {problems.length > 0 && <ul role="alert" className="space-y-1 rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => set({ step: 1 })} className="min-h-11 rounded-full bg-muted px-5 text-sm font-bold">Edit details</button>
                  <button type="button" onClick={() => void publish()} disabled={problems.length > 0} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-black text-primary-foreground disabled:opacity-40"><Check className="h-4 w-4" />Publish Reel</button>
                </div>
                {draft.rating === "r" && <p className="text-xs text-muted-foreground">R-rated Reels are shown only to members verified as 18+, whatever audience you choose.</p>}
                <p className="text-xs text-muted-foreground">Your Reel uploads in the background and is published as soon as it finishes. You'll see its progress, and a notice when it's live or if it needs another try. Your draft is kept until then.</p>
              </section>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
