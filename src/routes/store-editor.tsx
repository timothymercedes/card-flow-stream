import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Eye, Megaphone, ImageIcon, LayoutList, Library, LogOut, Monitor, Palette, RotateCcw, Save, Settings2, Share2, Smartphone, Sparkles, Store, Tablet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";
import { PANELS, PANEL_LABEL, StoreEditorPanel, type PanelKey } from "@/components/store-editor/StoreEditorPanels";
import { discardStoreDraft, getMyStoreDesign, saveStoreDesign } from "@/lib/storeAppearance.functions";
import { DEFAULT_LOOK, applyTemplate, sameDraft, type StoreDraft, type StoreIdentity, type StoreLook } from "@/lib/storeAppearance";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { isNative } from "@/lib/capacitor";

export const Route = createFileRoute("/store-editor")({
  component: StoreEditorPage,
  head: () => ({ meta: [
    { title: "Store Editor — PullBid Live" }, { name: "description", content: "Design your PullBid Live storefront: logo, banner, colours, layout, featured products and collections." },
    { property: "og:title", content: "Store Editor — PullBid Live" }, { property: "og:description", content: "Design your PullBid Live storefront." }, { name: "robots", content: "noindex" },
  ] }),
});

const ICON: Record<PanelKey, typeof Store> = { identity: Store, media: ImageIcon, colors: Palette, layout: LayoutList, featured: Sparkles, collections: Library, announcements: Megaphone, social: Share2, settings: Settings2 };
const DEVICES = [{ id: "desktop", label: "Desktop", width: 1280, icon: Monitor }, { id: "tablet", label: "Tablet", width: 820, icon: Tablet }, { id: "mobile", label: "Mobile", width: 390, icon: Smartphone }] as const;
type Design = Awaited<ReturnType<typeof getMyStoreDesign>>;

function StoreEditorPage() {
  useTxLanguage();
  const { user, loading } = useAuth();
  const read = useServerFn(getMyStoreDesign);
  const [design, setDesign] = useState<Design | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!user) return; let live = true; setFailed(false);
    read().then(d => { if (live) setDesign(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [user?.id]);

  const message = !user ? (loading ? "Loading…" : "Sign in to design your store") : failed ? "Your store could not be loaded. Please try again." : !design ? "Loading your store…"
    : !design.allowed ? "Store design is available once your store is approved." : !design.available ? "Saving store designs is not switched on yet." : null;
  if (message || !design || !user) return (
    <div className="administration-theme flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-sm space-y-4 text-center"><Store className="mx-auto size-10 text-primary" /><h1 className="text-xl font-bold">{tx("Store Editor")}</h1><p role="status" className="text-sm text-muted-foreground">{tx(message ?? "")}</p>
        {!user && !loading ? <Button asChild><Link to="/auth" search={{ returnTo: "/store-editor" }}>{tx("Sign in")}</Link></Button> : <Button variant="outline" asChild><Link to="/store">{tx("Seller Hub")}</Link></Button>}
      </div>
    </div>
  );
  return <Editor key={user.id} design={design} userId={user.id} />;
}

function Editor({ design, userId }: { design: Design; userId: string }) {
  const nav = useNavigate();
  const save = useServerFn(saveStoreDesign), discard = useServerFn(discardStoreDraft);
  const [published, setPublished] = useState<StoreDraft>(() => ({ look: design.published ?? DEFAULT_LOOK, identity: design.identity }));
  const [everPublished, setEverPublished] = useState(!!design.published);
  const [draft, setDraft] = useState<StoreDraft>(() => design.draft ?? { look: design.published ?? DEFAULT_LOOK, identity: design.identity });
  const [publishedAt, setPublishedAt] = useState(design.publishedAt);
  const [panel, setPanel] = useState<PanelKey>("identity");
  const [device, setDevice] = useState<typeof DEVICES[number]["id"]>("desktop");
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [tryTemplate, setTryTemplate] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // The server's own reason when a draft is refused (too large, not allowed…), so the message is never a guess.
  const [saveProblem, setSaveProblem] = useState("");
  const [publishing, setPublishing] = useState(false);
  // Tell followers about this redesign (first publication is always announced once; later ones only when chosen).
  const [announce, setAnnounce] = useState(false);
  const [confirm, setConfirm] = useState<null | "exit" | "reset">(null);
  const stored = useRef<StoreDraft | null>(design.draft);   // the draft the server holds
  const latest = useRef(draft); latest.current = draft;

  const changed = !sameDraft(draft, published);
  const setLook = useCallback((patch: Partial<StoreLook>) => setDraft(d => ({ ...d, look: { ...d.look, ...patch } })), []);
  const setIdentity = useCallback((patch: Partial<StoreIdentity>) => setDraft(d => ({ ...d, identity: { ...d.identity, ...patch } })), []);

  // What the preview shows: the draft, or the draft with a template being tried on.
  const shown = useMemo<StoreDraft>(() => tryTemplate ? { ...draft, look: applyTemplate(draft.look, tryTemplate) } : draft, [draft, tryTemplate]);
  const frame = useRef<HTMLIFrameElement>(null);
  const send = useCallback((d: StoreDraft) => { frame.current?.contentWindow?.postMessage({ type: "pb-store-draft", draft: d }, window.location.origin); }, []);
  useEffect(() => { send(shown); }, [shown, send]);
  const shownRef = useRef(shown); shownRef.current = shown;
  useEffect(() => {
    const ready = (e: MessageEvent) => { if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && (e.data as { type?: string } | null)?.type === "pb-store-ready") send(shownRef.current); };
    window.addEventListener("message", ready); return () => window.removeEventListener("message", ready);
  }, [send]);

  // Private draft, saved a moment after the last change; a draft equal to the published store is simply discarded.
  // One save at a time, always of the newest design: an older save can never land after a newer one.
  const saveOnce = useCallback(async () => {
    const d = latest.current;
    if (sameDraft(d, stored.current) || (!stored.current && sameDraft(d, published))) return true;
    setStatus("saving");
    try {
      if (sameDraft(d, published)) { await discard(); stored.current = null; }
      else { await save({ data: { draft: d as unknown as Record<string, unknown>, publish: false } }); stored.current = d; }
      setStatus("saved"); setSaveProblem("");
      // The preview re-reads pictures stored with the draft (a background uploaded a moment ago now exists on the server).
      frame.current?.contentWindow?.postMessage({ type: "pb-store-draft-saved" }, window.location.origin);
      return true;
    } catch (e) { setSaveProblem(e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : ""); setStatus("error"); return false; }
  }, [published, save, discard]);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const flush = useCallback(() => { queue.current = queue.current.then(saveOnce, saveOnce); return queue.current; }, [saveOnce]);
  useEffect(() => { if (publishing) return; const t = window.setTimeout(() => { void flush(); }, 1500); return () => window.clearTimeout(t); }, [draft, flush, publishing]);
  const pending = !sameDraft(draft, stored.current) && !(stored.current === null && sameDraft(draft, published));
  useEffect(() => {
    if (!pending) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  const publish = async () => {
    setPublishing(true);
    try {
      await queue.current.catch(() => false);
      const d = latest.current;
      const out = await save({ data: { draft: d as unknown as Record<string, unknown>, publish: true, announce: everPublished && announce } });
      setAnnounce(false);
      const next: StoreDraft = { look: out.published ?? d.look, identity: d.identity };
      stored.current = null; setPublished(next); setDraft(next); setEverPublished(true); setPublishedAt(out.publishedAt); setStatus("idle"); setTryTemplate(null);
      toast.success(tx("Your store design is published."));
    } catch (e) { toast.error(e instanceof Error && e.message ? e.message : tx("Your store design could not be saved. Please try again.")); }
    finally { setPublishing(false); }
  };
  const openPreview = async () => {
    // Inside the phone app a new window opens the system browser, where the owner is not signed in, and phone browsers
    // refuse a window opened after waiting for the draft to save. There the preview opens in this same view instead.
    const sameView = isNative() || window.matchMedia("(max-width: 1023px)").matches;
    await flush();
    if (sameView) { void nav({ to: "/seller/$username", params: { username: design.username }, search: { preview: "draft" } }); return; }
    window.open(`/seller/${encodeURIComponent(design.username)}?preview=draft`, "_blank", "noopener");
  };
  const exit = async () => { await flush(); void nav({ to: "/seller/$username", params: { username: design.username } }); };
  const unpublished = everPublished ? changed : true;
  const statusText = publishing ? "Publishing…" : status === "error" && pending ? (saveProblem ? `Draft not saved — ${saveProblem}` : "Draft not saved — check your connection") : pending ? "Saving draft…" : changed ? "Draft saved · not published yet" : everPublished ? "Published" : "Not published yet";

  // Preview scaling: the storefront is rendered at the device's real width and scaled to fit.
  const stage = useRef<HTMLDivElement>(null); const [box, setBox] = useState({ w: 800, h: 600 });
  useEffect(() => { const el = stage.current; if (!el) return; const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); setBox({ w: el.clientWidth, h: el.clientHeight }); return () => ro.disconnect(); }, []);
  const width = DEVICES.find(d => d.id === device)!.width; const scale = Math.max(0.1, Math.min(1, box.w / width));

  return (
    <div className="administration-theme flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-3 py-2 sm:px-4">
        <div className="mr-auto min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary">PullBid Live · {tx("Store Editor")}</p><h1 className="truncate text-sm font-bold sm:text-base">{design.shopName || `${design.username}’s Shop`}</h1></div>
        <p role="status" aria-live="polite" className={`order-last w-full text-xs sm:order-none sm:w-auto ${status === "error" && pending ? "text-destructive" : "text-muted-foreground"}`}>{tx(statusText)}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="ghost" disabled={!changed || publishing} onClick={() => setConfirm("reset")}><RotateCcw /><span className="hidden md:inline">{tx("Reset Changes")}</span><span className="sr-only md:hidden">{tx("Reset Changes")}</span></Button>
          <Button size="sm" variant="outline" disabled={!pending || publishing} onClick={async () => { if (await flush()) toast.success(tx("Draft saved privately. Shoppers still see your published store.")); else toast.error(tx("Your draft could not be saved.")); }}><FileText /><span className="hidden md:inline">{tx("Save Draft")}</span><span className="sr-only md:hidden">{tx("Save Draft")}</span></Button>
          <Button size="sm" variant="outline" onClick={openPreview}><Eye /><span className="hidden md:inline">{tx("Preview")}</span><span className="sr-only md:hidden">{tx("Preview")}</span></Button>
          {everPublished && changed && <label className="flex min-h-9 items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={announce} disabled={publishing} onChange={e => setAnnounce(e.target.checked)} />{tx("Announce this update to followers")}</label>}
          <Button size="sm" disabled={!unpublished || publishing} onClick={publish}><Save />{publishing ? tx("Publishing…") : tx("Publish Changes")}</Button>
          <Button size="sm" variant="ghost" onClick={() => (changed ? setConfirm("exit") : void exit())}><LogOut /><span className="hidden md:inline">{tx("Exit Editor")}</span><span className="sr-only md:hidden">{tx("Exit Editor")}</span></Button>
        </div>
      </header>

      <div className="flex shrink-0 gap-1 border-b border-border p-1.5 lg:hidden" role="tablist" aria-label={tx("Editor view")}>
        {(["edit", "preview"] as const).map(v => <button key={v} role="tab" aria-selected={mobileView === v} onClick={() => setMobileView(v)} className={`min-h-10 flex-1 rounded-lg text-sm font-semibold ${mobileView === v ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{tx(v === "edit" ? "Edit" : "Preview")}</button>)}
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[13.5rem_minmax(20rem,25rem)_minmax(0,1fr)]">
        <nav aria-label={tx("Editor sections")} className={`no-scrollbar shrink-0 gap-1 overflow-x-auto border-b border-border p-2 lg:flex lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r ${mobileView === "edit" ? "flex" : "hidden lg:flex"}`}>
          {PANELS.map(k => { const Icon = ICON[k]; return <button key={k} type="button" aria-current={panel === k ? "page" : undefined} onClick={() => setPanel(k)} className={`flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold transition-colors ${panel === k ? "bg-primary/15 text-primary ring-1 ring-primary/40" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}><Icon className="size-4 shrink-0" /><span className="whitespace-nowrap">{tx(PANEL_LABEL[k])}</span></button>; })}
        </nav>
        <div className={`min-h-0 flex-1 space-y-3 overflow-y-auto p-3 lg:border-r lg:border-border ${mobileView === "edit" ? "" : "hidden lg:block"}`}>
          <h2 className="text-lg font-bold">{tx(PANEL_LABEL[panel])}</h2>
          <StoreEditorPanel panel={panel} draft={draft} published={published} listings={design.listings} userId={userId} shopName={design.shopName} username={design.username} publishedAt={publishedAt}
            setLook={setLook} setIdentity={setIdentity} tryTemplate={tryTemplate} onTryTemplate={setTryTemplate} onApplyTemplate={id => { setDraft(d => ({ ...d, look: applyTemplate(d.look, id) })); setTryTemplate(null); }} />
        </div>
        <section aria-label={tx("Store preview")} className={`min-h-0 flex-1 flex-col bg-muted/40 ${mobileView === "preview" ? "flex" : "hidden lg:flex"}`}>
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <p className="truncate text-xs text-muted-foreground">{tryTemplate ? tx("Trying a template — press Apply to keep it") : tx("Live preview · updates as you edit")}</p>
            <div role="radiogroup" aria-label={tx("Preview size")} className="flex gap-1">{DEVICES.map(d => <button key={d.id} type="button" role="radio" aria-checked={device === d.id} aria-label={tx(d.label)} title={tx(d.label)} onClick={() => setDevice(d.id)} className={`flex size-9 items-center justify-center rounded-lg ${device === d.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}><d.icon className="size-4" /></button>)}</div>
          </div>
          <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden p-0">
            <div className="absolute left-1/2 top-0 origin-top overflow-hidden bg-background shadow-2xl" style={{ width, height: box.h / scale, transform: `translateX(-50%) scale(${scale})` }}>
              <iframe ref={frame} title={tx("Store preview")} src={`/seller/${encodeURIComponent(design.username)}?preview=draft`} className="h-full w-full border-0" />
            </div>
          </div>
        </section>
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={o => { if (!o) setConfirm(null); }}>
        <AlertDialogContent className="administration-theme">
          <AlertDialogHeader><AlertDialogTitle>{tx(confirm === "reset" ? "Reset your changes?" : "Leave with unpublished changes?")}</AlertDialogTitle>
            <AlertDialogDescription>{tx(confirm === "reset" ? "Your design goes back to what shoppers see now. Pictures, products and collections you already published are not affected." : "Your changes are kept as a private draft and will be here when you come back. Shoppers keep seeing your published store.")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{tx("Keep editing")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirm === "reset") { setDraft(published); setTryTemplate(null); } else void exit(); setConfirm(null); }}>{tx(confirm === "reset" ? "Reset Changes" : "Keep draft and exit")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
