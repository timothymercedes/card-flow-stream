import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Camera, Check, FolderOpen, Info, Loader2, RefreshCw, Trash2, Video } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { getReelPublishing } from "@/lib/reelPublish.functions";
import { REEL_CAPTION_MAX, REEL_MAX_CATEGORIES, REEL_RATINGS, composeReelCaption, parseHashtags, reelDraft, reelDraftProblems, reelExtension, reelFileProblem, type ReelRating } from "@/lib/reelCreator";
import { REEL_CATEGORY_GROUPS, reelCategoryLabel } from "@/lib/reelCategories";
import { captionParts } from "@/lib/reels";
import { queueReel } from "@/lib/uploadTasks";
import { uploads } from "@/lib/uploads";
import { createReelDraftSession } from "@/lib/reelDraftSession";

export const Route = createFileRoute("/reels_/new")({
  component: NewReelPage,
  head: () => ({ meta: [{ title: "Add Reel — PullBid Live" }, { name: "description", content: "Prepare and preview your PullBid Live Reel with audience and content-rating choices." }, { property: "og:title", content: "Add Reel — PullBid Live" }, { property: "og:description", content: "Prepare and preview a Reel on PullBid Live." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

const AUDIENCES = [
  { key: "public", label: "Everyone" },
  { key: "followers", label: "Followers" },
  { key: "friends", label: "Close friends" },
  { key: "only_me", label: "Only me" },
] as const;
type Audience = (typeof AUDIENCES)[number]["key"];
type Draft = { file: File | null; caption: string; tags: string; categories: string[]; rating: ReelRating | null; audience: Audience; comments: boolean; step: number };
const EMPTY: Draft = { file: null, caption: "", tags: "", categories: [], rating: null, audience: "public", comments: true, step: 0 };
// The draft stays while the app is open, so leaving this screen or a failed upload never loses the work.
const draftSession = createReelDraftSession<Draft>();
const STEPS = ["Video", "Details", "Preview"] as const;
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function NewReelPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const status = useQuery({ queryKey: ["reel-publishing"], queryFn: useServerFn(getReelPublishing), staleTime: 60_000 });
  const [draft, setDraft] = useState<Draft>(EMPTY);
  useEffect(() => {
    if (loading) return;
    setDraft(draftSession.read(user?.id ?? null) ?? EMPTY);
  }, [loading, user?.id]);
  const set = (patch: Partial<Draft>) => setDraft((d) => {
    const next = { ...d, ...patch };
    if (user) draftSession.save(user.id, next);
    return next;
  });
  const [url, setUrl] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [touch, setTouch] = useState(false);
  const [sending, setSending] = useState(false);
  const library = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);

  useEffect(() => { setTouch(window.matchMedia("(pointer: coarse)").matches); }, []);
  useEffect(() => {
    if (!draft.file) { setUrl(null); setSeconds(null); return; }
    const next = URL.createObjectURL(draft.file); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [draft.file]);

  const hashtags = useMemo(() => parseHashtags(draft.tags), [draft.tags]);
  const fields = { caption: draft.caption, hashtags, categories: draft.categories, rating: draft.rating };
  const problems = reelDraftProblems(fields, draft.file);
  const caption = composeReelCaption(fields);
  const open = status.data?.open === true;

  function choose(list: FileList | null) {
    const file = list?.[0]; if (!file) return;
    const problem = reelFileProblem(file);
    if (problem) { setFileError(problem); return; }
    setFileError(null); set({ file });
  }
  function toggleCategory(key: string) {
    if (draft.categories.includes(key)) set({ categories: draft.categories.filter((k) => k !== key) });
    else if (draft.categories.length < REEL_MAX_CATEGORIES) set({ categories: [...draft.categories, key] });
  }
  function publish() {
    if (!user || !draft.file || !draft.rating || problems.length || !open || sending) return;
    const extension = reelExtension(draft.file.type); if (!extension) return;
    const parsed = reelDraft.safeParse({ caption: draft.caption, hashtags, categories: draft.categories, rating: draft.rating, audience: draft.audience, allow_comments: draft.comments });
    if (!parsed.success) { toast.error("Some details need another look before publishing."); return; }
    setSending(true);
    const id = queueReel({ userId: user.id, video: draft.file, draft: parsed.data, extension });
    // The draft is cleared only once the Reel is really published; a failure keeps it here for another try.
    void uploads.whenDone(id).then(() => { draftSession.clear(user.id); }).catch(() => {});
    toast("Your Reel is uploading. You can keep browsing.");
    void navigate({ to: "/reels" });
  }

  if (!loading && !user) return (
    <AppShell><div className="mx-auto max-w-md px-4 py-16 text-center"><Video className="mx-auto h-10 w-10 text-primary" /><h1 className="mt-3 text-2xl font-black">Add Reel</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to post a video.</p>
      <Link to="/auth" search={{ returnTo: "/reels/new" }} className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-black text-primary-foreground">Sign in</Link></div></AppShell>
  );

  const chip = (on: boolean) => `min-h-11 rounded-full px-4 text-sm font-bold ring-1 ${on ? "bg-primary text-primary-foreground ring-primary" : "bg-muted text-muted-foreground ring-border hover:text-foreground"}`;
  const stage = (
    <div className="mx-auto w-full max-w-[280px]">
      <div className="relative aspect-[9/16] overflow-hidden rounded-2xl bg-muted ring-1 ring-border">
        {url ? <video key={url} data-testid="reel-preview" src={url} controls playsInline loop className="h-full w-full object-contain" onLoadedMetadata={(e) => setSeconds(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)} onError={() => { setFileError("This video can't be played on this device. Choose another one."); set({ file: null }); }} />
          : <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground"><Video className="h-8 w-8" />Your video shows here</div>}
      </div>
      {draft.file && <p className="mt-2 truncate text-center text-xs text-muted-foreground">{draft.file.name} · {(draft.file.size / 1024 / 1024).toFixed(1)} MB{seconds ? ` · ${time(seconds)}` : ""}</p>}
    </div>
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl px-4 pb-10">
        <h1 className="flex items-center gap-2 text-2xl font-black"><Video className="h-6 w-6 text-primary" />Add Reel</h1>
        <ol aria-label="Steps" className="mt-3 grid grid-cols-3 gap-2">
          {STEPS.map((label, i) => (
            <li key={label}><button type="button" aria-current={draft.step === i ? "step" : undefined} disabled={i > 0 && !draft.file} onClick={() => set({ step: i })}
              className={`flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-bold disabled:opacity-40 ${draft.step === i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
              <span className="text-xs opacity-70">{i + 1}</span>{label}</button></li>
          ))}
        </ol>
        {status.data && !open && (
          <p role="status" data-testid="reel-closed" className="mt-4 flex gap-2 rounded-2xl bg-muted p-3 text-sm ring-1 ring-border"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><strong>Posting Reels isn't open yet.</strong> You can set up and preview a Reel here. Publishing opens once video ratings and review are approved, and nothing is uploaded until then.</span></p>
        )}

        <div className="mt-5 grid gap-6 md:grid-cols-[280px_minmax(0,1fr)]">
          <div className={draft.step === 1 ? "hidden md:block" : ""}>{stage}</div>

          <div className="min-w-0">
            {draft.step === 0 && (
              <section aria-label="Choose a video" className="space-y-3">
                <input ref={library} type="file" accept="video/mp4,video/webm" className="sr-only" aria-label="Choose a video from this device" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
                <input ref={camera} type="file" accept="video/*" capture="user" className="sr-only" aria-label="Record a video" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
                <button type="button" onClick={() => library.current?.click()} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-card px-4 text-left font-bold ring-1 ring-border hover:ring-primary"><FolderOpen className="h-5 w-5 text-primary" />{draft.file ? "Choose a different video" : "Choose a video"}</button>
                {touch && <button type="button" onClick={() => camera.current?.click()} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-card px-4 text-left font-bold ring-1 ring-border hover:ring-primary"><Camera className="h-5 w-5 text-primary" />Record with camera</button>}
                {draft.file && <button type="button" onClick={() => set({ file: null })} className="flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-destructive"><Trash2 className="h-4 w-4" />Remove video</button>}
                {fileError && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">{fileError}</p>}
                <p className="text-xs text-muted-foreground">MP4 or WebM, up to 20 MB. Upright (9:16) videos fill the screen best.</p>
                <button type="button" disabled={!draft.file} onClick={() => set({ step: 1 })} className="min-h-11 w-full rounded-full bg-primary px-6 text-sm font-black text-primary-foreground disabled:opacity-40 sm:w-auto">Next: details</button>
              </section>
            )}

            {draft.step === 1 && (
              <section aria-label="Reel details" className="space-y-5">
                <label className="block"><span className="text-sm font-black">Caption</span>
                  <textarea value={draft.caption} maxLength={REEL_CAPTION_MAX} rows={3} onChange={(e) => set({ caption: e.target.value })} placeholder="Say something about your video" className="mt-1.5 w-full rounded-xl bg-card p-3 text-base ring-1 ring-border focus:ring-primary focus-visible:outline-hidden" />
                  <span className="text-xs text-muted-foreground">{draft.caption.length}/{REEL_CAPTION_MAX}</span></label>
                <label className="block"><span className="text-sm font-black">Hashtags</span>
                  <input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="#pulls #unboxing" autoCapitalize="none" className="mt-1.5 min-h-11 w-full rounded-xl bg-card px-3 text-base ring-1 ring-border focus:ring-primary focus-visible:outline-hidden" />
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
                  <button type="button" onClick={publish} disabled={!open || problems.length > 0 || sending || status.isPending} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-black text-primary-foreground disabled:opacity-40">
                    {sending || status.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Publish Reel</button>
                  {status.isError && <button type="button" onClick={() => void status.refetch()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-muted px-5 text-sm font-bold"><RefreshCw className="h-4 w-4" />Check again</button>}
                </div>
                {status.isError && <p role="alert" className="text-sm font-semibold text-destructive">We couldn't check whether publishing is open. Check your connection and try again. Your Reel is still here.</p>}
                {open && <p className="text-xs text-muted-foreground">Your Reel uploads in the background. You'll see its progress, and a notice when it's published or if it needs another try.</p>}
              </section>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
