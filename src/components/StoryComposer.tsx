import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  X, Globe, Users, Lock, Camera, ImagePlus, Type, Trash2, Loader2, Undo2, Redo2, Smile, Brush, Palette, Plus, Copy,
  ArrowUpToLine, ArrowDownToLine, Pencil, Check, Star, RotateCw, AlertTriangle, Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { publishStory } from "@/lib/storyPublish.functions";
import { MAX_STORY_ITEMS, MAX_VIDEO_SECONDS, STORY_COLORS, STORY_STICKERS, storyBackground, type StoryOverlay } from "@/lib/stories";
import {
  addOverlay, duplicateOverlay, emptyHistory, extendPath, moveOverlay, patchOverlay, placeable, pushRecent, redo, remember, removeOverlay,
  reorderOverlay, setBackground, transformOverlay, undo, type History,
} from "@/lib/storyEditor";
import { compressStoryImage, solidStoryImage, uploadStoryFile, withRetry, withTimeout } from "@/lib/storyUpload";
import { DrawStroke, OverlayContent, overlayBoxStyle, overlayTextStyle } from "@/components/StoryOverlayLayer";

type Item = {
  id: string; file: File | null; url: string; video: boolean; blank: boolean; overlays: StoryOverlay[];
  status: "ready" | "working" | "done" | "failed" | "blocked"; stage: string; progress: number;
  path?: string; tried?: boolean; error?: string;
};
type Panel = "stickers" | "draw" | "bg" | null;
type Drag =
  | { kind: "move"; idx: number; startX: number; startY: number; ox: number; oy: number; moved: boolean; wasSelected: boolean; snapshot: StoryOverlay[] }
  | { kind: "transform"; idx: number; cx: number; cy: number; d0: number; a0: number; s0: number; r0: number; moved: boolean; snapshot: StoryOverlay[] }
  | { kind: "pinch"; idx: number; d0: number; a0: number; s0: number; r0: number; moved: boolean; snapshot: StoryOverlay[] }
  | { kind: "draw"; idx: number };

const VIS = [
  { v: "public", icon: Globe, label: "Public" },
  { v: "followers", icon: Users, label: "Followers" },
  { v: "close_friends", icon: Lock, label: "Close friends" },
] as const;
const LOOKS = [{ v: "box", label: "Shaded" }, { v: "plain", label: "Plain" }, { v: "fill", label: "Filled" }] as const;
const BRUSHES = [{ w: 6, label: "Thin" }, { w: 12, label: "Medium" }, { w: 24, label: "Thick" }] as const;
const RECENT_KEY = "pb.story.recentStickers", FAV_KEY = "pb.story.favoriteStickers";

function videoSeconds(url: string) {
  return new Promise<number>((res) => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => res(v.duration || 0); v.onerror = () => res(0); v.src = url; });
}
function readList(key: string) {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").slice(0, 24) : []; } catch { return []; }
}
function saveList(key: string, list: string[]) { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ } }

/** Text typed straight onto the story. The parent commits it when typing ends. */
function EditableText({ o, innerRef, onDone }: { o: StoryOverlay; innerRef: RefObject<HTMLSpanElement | null>; onDone: () => void }) {
  useLayoutEffect(() => {
    const el = innerRef.current; if (!el) return;
    el.textContent = o.value; el.focus();
    const range = document.createRange(); range.selectNodeContents(el); range.collapse(false);
    const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span ref={innerRef} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Story text" data-testid="story-text-input"
      style={{ ...overlayTextStyle(o), minWidth: "14cqw", minHeight: "1.25em", outline: "none", cursor: "text", userSelect: "text" }}
      onBlur={onDone} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }}
      onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain").slice(0, 200)); }} />
  );
}

export function StoryComposer({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const { user, profile } = useAuth();
  const publish = useServerFn(publishStory);
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState(0);
  const [hist, setHist] = useState<Record<string, History<StoryOverlay[]>>>({});
  const [panel, setPanel] = useState<Panel>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [textColor, setTextColor] = useState<string>(STORY_COLORS[0]);
  const [textLook, setTextLook] = useState<(typeof LOOKS)[number]["v"]>("box");
  const [brush, setBrush] = useState<{ c: string; w: number }>({ c: STORY_COLORS[2], w: 12 });
  const [recent, setRecent] = useState<string[]>([]);
  const [favs, setFavs] = useState<string[]>([]);
  const [share, setShare] = useState(false);
  const [visibility, setVisibility] = useState<(typeof VIS)[number]["v"]>("public");
  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLSpanElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const skipClick = useRef(false);
  const editMeta = useRef<{ isNew: boolean; snapshot: StoryOverlay[] } | null>(null);
  const lastRecord = useRef<{ tag: string; at: number }>({ tag: "", at: 0 });
  const sequence = useRef<string | null>(null);
  const itemsRef = useRef(items); itemsRef.current = items;

  const cur = items[sel];
  const overlays = cur?.overlays ?? [];
  const history = cur ? hist[cur.id] ?? emptyHistory<StoryOverlay[]>() : emptyHistory<StoryOverlay[]>();
  const active = selected !== null ? overlays[selected] : undefined;
  const unfinished = items.some((i) => i.status !== "done");

  useEffect(() => { setRecent(readList(RECENT_KEY)); setFavs(readList(FAV_KEY)); }, []);
  useEffect(() => () => itemsRef.current.forEach((i) => { if (i.url) URL.revokeObjectURL(i.url); }), []);
  useEffect(() => {
    if (!items.length) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [items.length]);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);

  // ---- overlay state helpers -------------------------------------------------
  function record(snapshot: StoryOverlay[]) {
    if (!cur) return;
    const id = cur.id;
    setHist((h) => ({ ...h, [id]: remember(h[id] ?? emptyHistory<StoryOverlay[]>(), snapshot) }));
  }
  /** Groups quick repeats of one adjustment (a slider drag) into a single undo step. */
  function recordOnce(tag: string) {
    const now = Date.now();
    if (lastRecord.current.tag !== tag || now - lastRecord.current.at > 900) record(overlays);
    lastRecord.current = { tag, at: now };
  }
  function update(fn: (list: StoryOverlay[]) => StoryOverlay[]) {
    if (!cur) return;
    const id = cur.id;
    setItems((c) => c.map((it) => (it.id === id ? { ...it, overlays: fn(it.overlays) } : it)));
  }
  function change(fn: (list: StoryOverlay[]) => StoryOverlay[]) { record(overlays); update(fn); }
  function patchItem(id: string, patch: Partial<Item>) { setItems((c) => c.map((it) => (it.id === id ? { ...it, ...patch } : it))); }
  function pct(e: { clientX: number; clientY: number }) {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, rect: r };
  }
  function stepHistory(dir: "undo" | "redo") {
    if (!cur) return;
    if (editing !== null) commitEdit();
    const res = dir === "undo" ? undo(history, overlays) : redo(history, overlays);
    if (!res) return;
    const id = cur.id;
    setHist((h) => ({ ...h, [id]: res.history }));
    setItems((c) => c.map((it) => (it.id === id ? { ...it, overlays: res.value } : it)));
    setSelected(null); setEditing(null);
  }

  // ---- media -------------------------------------------------------------------
  async function add(files: FileList | null) {
    if (!files) return;
    const room = MAX_STORY_ITEMS - items.length;
    const picked = [...files].slice(0, room);
    if (files.length > room) toast.error(`Up to ${MAX_STORY_ITEMS} photos or videos per story`);
    const next: Item[] = [];
    for (const f of picked) {
      const video = f.type.startsWith("video/");
      if (!video && !f.type.startsWith("image/")) { toast.error(`${f.name}: not a photo or video`); continue; }
      if (f.size > 50 * 1024 * 1024) { toast.error(`${f.name}: larger than 50 MB`); continue; }
      const url = URL.createObjectURL(f);
      if (video && (await videoSeconds(url)) > MAX_VIDEO_SECONDS + 0.5) { toast.error(`${f.name}: videos can be up to ${MAX_VIDEO_SECONDS} seconds`); URL.revokeObjectURL(url); continue; }
      next.push({ id: crypto.randomUUID(), file: f, url, video, blank: false, overlays: [], status: "ready", stage: "", progress: 0 });
    }
    if (next.length) { setItems((c) => [...c, ...next]); setSel(items.length); setSelected(null); }
    if (gallery.current) gallery.current.value = ""; if (camera.current) camera.current.value = "";
  }
  function addBlank() {
    if (items.length >= MAX_STORY_ITEMS) return;
    setItems((c) => [...c, { id: crypto.randomUUID(), file: null, url: "", video: false, blank: true, overlays: [{ kind: "bg", value: "#1e1b4b", x: 0, y: 0 }], status: "ready", stage: "", progress: 0 }]);
    setSel(items.length); setSelected(null);
  }
  function removeItem(i: number) {
    const it = items[i]; if (!it) return;
    if (it.url) URL.revokeObjectURL(it.url);
    setItems((c) => c.filter((_, j) => j !== i)); setSel((s) => Math.max(0, Math.min(s, items.length - 2)));
    setSelected(null); setEditing(null);
  }
  function pickPart(i: number) { if (editing !== null) commitEdit(); setSel(i); setSelected(null); }

  // ---- text ----------------------------------------------------------------------
  function addTextAt(x: number, y: number) {
    if (!cur || !placeable(overlays)) { toast.error("This part is full. Remove something first."); return; }
    const o: StoryOverlay = { kind: "text", value: "", x: Math.round(x), y: Math.round(y), s: 1, r: 0, c: textColor, f: textLook };
    editMeta.current = { isNew: true, snapshot: overlays };
    // Render the text box now so focusing it happens inside the tap; phones only open the keyboard then.
    flushSync(() => { update((l) => addOverlay(l, o)); setSelected(overlays.length); setEditing(overlays.length); setPanel(null); setArmed(null); });
    editRef.current?.focus();
  }
  function startEdit(i: number) {
    editMeta.current = { isNew: false, snapshot: overlays };
    flushSync(() => { setSelected(i); setEditing(i); });
    editRef.current?.focus();
  }
  function commitEdit() {
    const i = editing, meta = editMeta.current;
    if (i === null) return;
    const value = (editRef.current?.innerText ?? "").replace(/\u00a0/g, " ").trim().slice(0, 200);
    editMeta.current = null; setEditing(null);
    const before = overlays[i]?.value ?? "";
    if (!value) { if (meta && !meta.isNew) record(meta.snapshot); update((l) => removeOverlay(l, i)); setSelected(null); return; }
    if (meta && (meta.isNew || value !== before)) record(meta.snapshot);
    update((l) => patchOverlay(l, i, { value }));
  }

  // ---- stickers ----------------------------------------------------------------
  function arm(sticker: string) { if (editing !== null) commitEdit(); setArmed(sticker); setSelected(null); }
  function placeSticker(sticker: string, x: number, y: number) {
    if (!placeable(overlays)) { toast.error("This part is full. Remove something first."); return; }
    change((l) => addOverlay(l, { kind: "sticker", value: sticker, x: Math.round(x), y: Math.round(y), s: 1, r: 0 }));
    setRecent((r) => { const n = pushRecent(r, sticker); saveList(RECENT_KEY, n); return n; });
  }
  function toggleFav(sticker: string) {
    setFavs((f) => { const n = f.includes(sticker) ? f.filter((s) => s !== sticker) : [sticker, ...f].slice(0, 24); saveList(FAV_KEY, n); return n; });
  }

  // ---- pointer handling ---------------------------------------------------------
  const interactive = panel !== "draw" && !armed;
  function elDown(e: RPointerEvent<HTMLDivElement>, i: number) {
    if (!interactive || editing === i) return;
    e.stopPropagation();
    const o = overlays[i]; if (!o) return;
    if (editing !== null) commitEdit();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: "move", idx: i, startX: e.clientX, startY: e.clientY, ox: o.x, oy: o.y, moved: false, wasSelected: selected === i, snapshot: overlays };
    setSelected(i);
  }
  function elMove(e: RPointerEvent<HTMLDivElement>) {
    const d = drag.current; if (!d || d.kind !== "move") return;
    const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) { d.moved = true; record(d.snapshot); }
    const r = stageRef.current!.getBoundingClientRect();
    update((l) => moveOverlay(l, d.idx, d.ox + (dx / r.width) * 100, d.oy + (dy / r.height) * 100));
  }
  function elUp(i: number) {
    const d = drag.current;
    if (d?.kind !== "move") return;
    drag.current = null;
    if (!d.moved && d.wasSelected && overlays[i]?.kind === "text") startEdit(i);
  }
  function handleDown(e: RPointerEvent<HTMLButtonElement>, i: number) {
    e.stopPropagation(); e.preventDefault();
    const o = overlays[i]; if (!o) return;
    const { rect } = pct(e);
    const cx = rect.left + (o.x / 100) * rect.width, cy = rect.top + (o.y / 100) * rect.height;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: "transform", idx: i, cx, cy, d0: Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy)), a0: Math.atan2(e.clientY - cy, e.clientX - cx), s0: o.s ?? 1, r0: o.r ?? 0, moved: false, snapshot: overlays };
  }
  function handleMove(e: RPointerEvent<HTMLButtonElement>) {
    const d = drag.current; if (!d || d.kind !== "transform") return;
    if (!d.moved) { d.moved = true; record(d.snapshot); }
    const dist = Math.hypot(e.clientX - d.cx, e.clientY - d.cy), angle = Math.atan2(e.clientY - d.cy, e.clientX - d.cx);
    update((l) => transformOverlay(l, d.idx, d.s0 * (dist / d.d0), d.r0 + ((angle - d.a0) * 180) / Math.PI));
  }
  function stageDownCapture(e: RPointerEvent<HTMLDivElement>) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && selected !== null && interactive && editing === null) {
      const [a, b] = [...pointers.current.values()]; const o = overlays[selected];
      if (a && b && o) drag.current = { kind: "pinch", idx: selected, d0: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)), a0: Math.atan2(b.y - a.y, b.x - a.x), s0: o.s ?? 1, r0: o.r ?? 0, moved: false, snapshot: overlays };
    }
  }
  function stageMoveCapture(e: RPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current; if (!d || d.kind !== "pinch") return;
    const [a, b] = [...pointers.current.values()]; if (!a || !b) return;
    if (!d.moved) { d.moved = true; record(d.snapshot); }
    const dist = Math.hypot(b.x - a.x, b.y - a.y), angle = Math.atan2(b.y - a.y, b.x - a.x);
    update((l) => transformOverlay(l, d.idx, d.s0 * (dist / d.d0), d.r0 + ((angle - d.a0) * 180) / Math.PI));
  }
  function stageUpCapture(e: RPointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (drag.current?.kind === "pinch") { drag.current = null; skipClick.current = true; }
  }
  function stageDown(e: RPointerEvent<HTMLDivElement>) {
    if (panel !== "draw" || !cur) return;
    if (!placeable(overlays)) { toast.error("This part is full. Remove something first."); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = pct(e);
    record(overlays);
    update((l) => addOverlay(l, { kind: "draw", value: extendPath("", x, y), x: 0, y: 0, c: brush.c, w: brush.w }));
    drag.current = { kind: "draw", idx: overlays.length };
  }
  function stageMove(e: RPointerEvent<HTMLDivElement>) {
    const d = drag.current; if (!d || d.kind !== "draw") return;
    const { x, y } = pct(e);
    update((l) => l.map((o, j) => (j === d.idx && o.kind === "draw" ? { ...o, value: extendPath(o.value, x, y) } : o)));
  }
  function stageUp() {
    const d = drag.current; if (!d || d.kind !== "draw") return;
    drag.current = null;
    // A single tap leaves a dot.
    update((l) => l.map((o, j) => (j === d.idx && o.kind === "draw" && !o.value.includes("L") ? { ...o, value: `${o.value}L${o.value.slice(1)}` } : o)));
  }
  function stageClick(e: React.MouseEvent<HTMLDivElement>) {
    if (panel === "draw" || !cur) return;
    if (skipClick.current) { skipClick.current = false; return; }
    const { x, y } = pct(e);
    if (armed) return placeSticker(armed, x, y);
    if (editing !== null) return commitEdit();
    if (selected !== null) return setSelected(null);
    addTextAt(x, y);
  }

  // ---- publishing ----------------------------------------------------------------
  async function post() {
    if (!user || !profile || !items.length || posting) return;
    if (editing !== null) commitEdit();
    setPosting(true);
    if (sequence.current === null && items.length > 1) sequence.current = crypto.randomUUID();
    const list = itemsRef.current;
    let done = 0, pending = 0, failed = 0, blocked = 0;
    for (let i = 0; i < list.length; i++) {
      const it = itemsRef.current.find((x) => x.id === list[i]!.id);
      if (!it) continue;
      if (it.status === "done") { done++; continue; }
      if (it.status === "blocked") { blocked++; continue; }
      patchItem(it.id, { status: "working", stage: "Getting ready", progress: 0, error: "" });
      try {
        let path = it.path;
        if (!path) {
          const prepared = it.blank ? { blob: await solidStoryImage(storyBackground(it.overlays)), type: "image/jpeg", ext: "jpg" }
            : it.video ? { blob: it.file as Blob, type: it.file?.type || "video/mp4", ext: (it.file?.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4" }
            : await compressStoryImage(it.file!);
          const target = `${user.id}/${Date.now()}-${i}.${prepared.ext}`;
          patchItem(it.id, { stage: "Uploading" });
          await withRetry(async (attempt) => {
            const { data } = await supabase.auth.getSession();
            if (!data.session) throw Object.assign(new Error("Please sign in again"), { fatal: true });
            if (attempt > 1) patchItem(it.id, { stage: `Uploading (try ${attempt})`, progress: 0 });
            await uploadStoryFile({ path: target, blob: prepared.blob, type: prepared.type, token: data.session.access_token, onProgress: (f) => patchItem(it.id, { progress: f }) });
          });
          path = target; patchItem(it.id, { path });
        }
        patchItem(it.id, { stage: "Checking and publishing", progress: 1 });
        // If an earlier try reached the server before the connection dropped, do not post it twice.
        const already = it.tried ? (await supabase.from("stories").select("id,moderation_status").eq("user_id", user.id).eq("image_url", path).maybeSingle()).data : null;
        if (already) { if (already.moderation_status === "pending") pending++; }
        else {
          patchItem(it.id, { tried: true });
          const res = await withTimeout(publish({ data: {
            path, caption: i === 0 && caption.trim() ? caption.trim().slice(0, 300) : null, visibility,
            mediaType: it.video ? "video" : "image", sequenceId: sequence.current, overlays: it.overlays,
          } }), 90_000, "Publishing took too long. Your story is still here — try again.");
          if (!res.ok) {
            await supabase.storage.from("stories").remove([path]);
            patchItem(it.id, { status: "blocked", stage: "", error: `Not allowed: ${res.reason || "inappropriate content"}` });
            blocked++; continue;
          }
          if (res.status === "pending") pending++;
        }
        done++;
        patchItem(it.id, { status: "done", stage: "Posted", progress: 1 });
      } catch (e) {
        failed++;
        patchItem(it.id, { status: "failed", stage: "", error: e instanceof Error && e.message ? e.message : "Couldn't post this part" });
      }
    }
    setPosting(false);
    if (done) onPosted();
    if (!failed && done) {
      toast.success(pending ? "Story posted — it will show once review finishes" : blocked ? `Story posted (${blocked} part${blocked > 1 ? "s" : ""} not allowed)` : done > 1 ? `Story posted (${done} parts)` : "Story posted");
      onClose();
    }
  }
  function requestClose() {
    if (posting) return;
    if (items.length && unfinished && !confirm("Discard this story? Your edits will be lost.")) return;
    onClose();
  }

  const failedParts = items.filter((i) => i.status === "failed" || i.status === "blocked");
  const overall = items.length ? items.reduce((a, i) => a + (i.status === "done" ? 1 : i.status === "working" ? i.progress * 0.8 + (i.stage.startsWith("Checking") ? 0.1 : 0) : 0), 0) / items.length : 0;
  const working = items.find((i) => i.status === "working");
  const tool = "flex min-h-12 min-w-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold";
  const icon = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted disabled:opacity-35";
  const swatches = (value: string | undefined, pick: (c: string) => void, label: string) => (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      {STORY_COLORS.map((c) => <button key={c} type="button" aria-label={`${label} ${c}`} aria-pressed={value === c} onClick={() => pick(c)} className={`h-8 w-8 shrink-0 rounded-full border border-border ${value === c ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : ""}`} style={{ background: c }} />)}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-background/90 backdrop-blur-sm" onClick={requestClose}>
      <div onClick={(e) => e.stopPropagation()} className="relative flex h-[100dvh] w-full max-w-lg flex-col overflow-hidden bg-card pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:h-[94dvh] sm:rounded-2xl sm:ring-1 sm:ring-border" role="dialog" aria-label="Story Studio">
        <input ref={gallery} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => void add(e.target.files)} data-testid="story-files" />
        <input ref={camera} type="file" accept="image/*,video/*" capture="environment" className="hidden" onChange={(e) => void add(e.target.files)} />

        {/* top bar */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/70 px-2 py-1.5">
          <button type="button" aria-label="Close" disabled={posting} onClick={requestClose} className={icon}><X className="h-5 w-5" /></button>
          <p className="truncate text-sm font-black">Story Studio{items.length > 1 ? ` · part ${sel + 1} of ${items.length}` : ""}</p>
          <div className="flex items-center gap-1.5">
            {cur && <>
              <button type="button" aria-label="Undo" disabled={!history.past.length || posting} onClick={() => stepHistory("undo")} className={icon}><Undo2 className="h-5 w-5" /></button>
              <button type="button" aria-label="Redo" disabled={!history.future.length || posting} onClick={() => stepHistory("redo")} className={icon}><Redo2 className="h-5 w-5" /></button>
              <button type="button" disabled={posting} onClick={() => { if (editing !== null) commitEdit(); setSelected(null); setArmed(null); setPanel(null); setShare(true); }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-black text-primary-foreground disabled:opacity-50">Next</button>
            </>}
          </div>
        </div>

        {!cur ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
            <p className="text-center text-lg font-black">What do you want to share?</p>
            <div className="grid w-full max-w-sm gap-2">
              <button type="button" onClick={() => gallery.current?.click()} className="flex min-h-14 items-center gap-3 rounded-2xl bg-primary px-5 text-sm font-black text-primary-foreground"><ImagePlus className="h-6 w-6" />Photos & videos</button>
              <button type="button" onClick={() => camera.current?.click()} className="flex min-h-14 items-center gap-3 rounded-2xl bg-muted px-5 text-sm font-black"><Camera className="h-6 w-6" />Camera</button>
              <button type="button" onClick={addBlank} className="flex min-h-14 items-center gap-3 rounded-2xl bg-muted px-5 text-sm font-black"><Type className="h-6 w-6" />Text on a colour</button>
            </div>
            <p className="text-center text-xs text-muted-foreground">Up to {MAX_STORY_ITEMS} parts · videos up to {MAX_VIDEO_SECONDS}s</p>
          </div>
        ) : (<>
          {/* stage */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-background p-2 [container-type:size]">
            <div ref={stageRef} data-testid="story-canvas"
              className={`@container relative aspect-[9/16] touch-none select-none overflow-hidden rounded-xl ring-1 ring-border ${panel === "draw" ? "cursor-crosshair" : armed ? "cursor-copy" : "cursor-text"}`}
              style={{ width: "min(100cqw, calc(100cqh * 9 / 16))", background: storyBackground(overlays) }}
              onPointerDownCapture={stageDownCapture} onPointerMoveCapture={stageMoveCapture} onPointerUpCapture={stageUpCapture} onPointerCancelCapture={stageUpCapture}
              onPointerDown={stageDown} onPointerMove={stageMove} onPointerUp={stageUp} onPointerCancel={stageUp} onClick={stageClick}
              onDragOver={(e) => { if (e.dataTransfer.types.includes("text/plain")) e.preventDefault(); }}
              onDrop={(e) => { const s = e.dataTransfer.getData("text/plain"); if (STORY_STICKERS.includes(s)) { e.preventDefault(); const { x, y } = pct(e); placeSticker(s, x, y); } }}>
              {cur.blank ? null : cur.video
                ? <video key={cur.id} src={cur.url} muted loop autoPlay playsInline className="pointer-events-none h-full w-full object-contain" />
                : <img key={cur.id} src={cur.url} alt="Story part preview" draggable={false} className="pointer-events-none h-full w-full object-contain" />}
              {overlays.map((o, i) => o.kind === "bg" ? null : o.kind === "draw" ? <DrawStroke key={i} o={o} /> : (
                <div key={i} data-testid="story-element" className={`absolute touch-none ${interactive ? (selected === i ? "cursor-grab" : "cursor-pointer") : "pointer-events-none"}`} style={{ ...overlayBoxStyle(o), zIndex: selected === i ? 5 : undefined }}
                  onPointerDown={(e) => elDown(e, i)} onPointerMove={elMove} onPointerUp={() => elUp(i)} onPointerCancel={() => { drag.current = null; }} onClick={(e) => e.stopPropagation()}>
                  {editing === i ? <EditableText o={o} innerRef={editRef} onDone={commitEdit} /> : <OverlayContent o={o} />}
                  {selected === i && editing !== i && <>
                    <span className="pointer-events-none absolute -inset-1.5 rounded-lg border-2 border-dashed border-primary" />
                    <button type="button" aria-label="Drag to resize and rotate" onPointerDown={(e) => handleDown(e, i)} onPointerMove={handleMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onClick={(e) => e.stopPropagation()}
                      className="absolute -bottom-5 -right-5 flex h-9 w-9 touch-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg" style={{ transform: `scale(${1 / (o.s ?? 1)})` }}><Maximize2 className="h-4 w-4" /></button>
                  </>}
                </div>
              ))}
              {(armed || panel === "draw" || (!overlays.some((o) => o.kind !== "bg") && editing === null)) && (
                <p className="pointer-events-none absolute inset-x-3 top-3 z-10 rounded-full bg-background/75 px-3 py-1.5 text-center text-[11px] font-bold text-foreground backdrop-blur">
                  {armed ? `Tap to place ${armed} — tap again for more` : panel === "draw" ? "Draw with your finger" : "Tap anywhere to type"}
                </p>
              )}
            </div>
          </div>

          {/* selection controls */}
          {active && editing === null && selected !== null && (
            <div className="space-y-2 border-t border-border/70 px-3 py-2" data-testid="story-selection-bar">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {active.kind === "text" && <button type="button" aria-label="Edit text" onClick={() => startEdit(selected)} className={icon}><Pencil className="h-4 w-4" /></button>}
                <button type="button" aria-label="Duplicate" onClick={() => { const r = duplicateOverlay(overlays, selected); if (r.index !== selected) { record(overlays); update(() => r.list); setSelected(r.index); } }} className={icon}><Copy className="h-4 w-4" /></button>
                <button type="button" aria-label="Bring forward" onClick={() => { const r = reorderOverlay(overlays, selected, 1); if (r.index !== selected) { record(overlays); update(() => r.list); setSelected(r.index); } }} className={icon}><ArrowUpToLine className="h-4 w-4" /></button>
                <button type="button" aria-label="Send backward" onClick={() => { const r = reorderOverlay(overlays, selected, -1); if (r.index !== selected && r.list[selected]?.kind !== "bg") { record(overlays); update(() => r.list); setSelected(r.index); } }} className={icon}><ArrowDownToLine className="h-4 w-4" /></button>
                <button type="button" aria-label="Delete" onClick={() => { change((l) => removeOverlay(l, selected)); setSelected(null); }} className={`${icon} text-destructive`}><Trash2 className="h-4 w-4" /></button>
                <label className="ml-1 flex min-w-32 flex-1 items-center gap-2 text-[11px] font-bold text-muted-foreground">Size
                  <input type="range" aria-label="Size" min={0.3} max={4} step={0.05} value={active.s ?? 1} onChange={(e) => { recordOnce(`size-${selected}`); update((l) => transformOverlay(l, selected, Number(e.target.value), active.r ?? 0)); }} className="h-11 min-w-0 flex-1 accent-primary" /></label>
              </div>
              {active.kind === "text" && (
                <div className="flex items-center gap-3 overflow-x-auto pb-1">
                  {swatches(active.c ?? "#ffffff", (c) => { setTextColor(c); change((l) => patchOverlay(l, selected, { c })); }, "Text colour")}
                  <div className="flex shrink-0 gap-1" role="group" aria-label="Text style">
                    {LOOKS.map((k) => <button key={k.v} type="button" aria-pressed={(active.f ?? "box") === k.v} onClick={() => { setTextLook(k.v); change((l) => patchOverlay(l, selected, { f: k.v })); }} className={`min-h-9 rounded-full px-3 text-[11px] font-bold ${(active.f ?? "box") === k.v ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{k.label}</button>)}
                  </div>
                </div>
              )}
            </div>
          )}
          {editing !== null && (
            <div className="flex items-center justify-between gap-3 border-t border-border/70 px-3 py-2">
              <p className="text-xs text-muted-foreground">Type on the story, then tap Done.</p>
              <button type="button" onClick={commitEdit} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-black text-primary-foreground"><Check className="h-4 w-4" />Done</button>
            </div>
          )}

          {/* tool panels */}
          {panel === "stickers" && (
            <div className="max-h-56 space-y-2 overflow-y-auto border-t border-border/70 px-3 py-2" data-testid="story-sticker-tray">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold">{armed ? `${armed} selected — tap the story as many times as you like` : "Pick a sticker, then tap the story. You can also drag one on."}</p>
                <div className="flex shrink-0 gap-1.5">
                  {armed && <button type="button" aria-pressed={favs.includes(armed)} aria-label={favs.includes(armed) ? "Remove from favourites" : "Add to favourites"} onClick={() => toggleFav(armed)} className={icon}><Star className={`h-4 w-4 ${favs.includes(armed) ? "fill-gold text-gold" : ""}`} /></button>}
                  <button type="button" onClick={() => { setArmed(null); setPanel(null); }} className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-xs font-black text-primary-foreground">Done</button>
                </div>
              </div>
              {([["Recent", recent], ["Favourites", favs], ["All stickers", STORY_STICKERS]] as const).map(([title, list]) => list.length > 0 && (
                <div key={title}>
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((st) => <button key={st} type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", st)} aria-label={`Sticker ${st}`} aria-pressed={armed === st} onClick={() => arm(st)} className={`h-11 w-11 rounded-xl text-2xl ${armed === st ? "bg-primary/25 ring-2 ring-primary" : "bg-muted"}`}>{st}</button>)}
                  </div>
                </div>
              ))}
            </div>
          )}
          {panel === "draw" && (
            <div className="flex items-center gap-3 overflow-x-auto border-t border-border/70 px-3 py-2">
              {swatches(brush.c, (c) => setBrush((b) => ({ ...b, c })), "Brush colour")}
              <div className="flex shrink-0 gap-1" role="group" aria-label="Brush size">
                {BRUSHES.map((b) => <button key={b.w} type="button" aria-pressed={brush.w === b.w} onClick={() => setBrush((x) => ({ ...x, w: b.w }))} className={`min-h-9 rounded-full px-3 text-[11px] font-bold ${brush.w === b.w ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{b.label}</button>)}
              </div>
              <button type="button" onClick={() => setPanel(null)} className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-full bg-primary px-4 text-xs font-black text-primary-foreground">Done</button>
            </div>
          )}
          {panel === "bg" && (
            <div className="flex items-center gap-3 overflow-x-auto border-t border-border/70 px-3 py-2">
              {swatches(storyBackground(overlays), (c) => change((l) => setBackground(l, c)), "Background colour")}
              <p className="shrink-0 text-[11px] text-muted-foreground">{cur.blank ? "Fills the whole story" : "Shows around your photo"}</p>
              <button type="button" onClick={() => setPanel(null)} className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-full bg-primary px-4 text-xs font-black text-primary-foreground">Done</button>
            </div>
          )}

          {/* parts */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-border/70 px-3 py-2">
            {items.map((it, i) => (
              <button key={it.id} type="button" onClick={() => pickPart(i)} aria-label={`Part ${i + 1}`} aria-current={i === sel} className={`relative h-14 w-9 shrink-0 overflow-hidden rounded-md ${i === sel ? "ring-2 ring-primary" : "ring-1 ring-border"}`} style={{ background: storyBackground(it.overlays) }}>
                {it.blank ? <Type className="m-auto h-4 w-4 text-white" /> : it.video ? <video src={it.url} muted className="h-full w-full object-cover" /> : <img src={it.url} alt="" className="h-full w-full object-cover" />}
                {it.status === "failed" && <span className="absolute inset-x-0 bottom-0 bg-destructive text-center text-[9px] font-bold text-destructive-foreground">retry</span>}
                {it.status === "done" && <span className="absolute inset-x-0 bottom-0 bg-primary text-center text-[9px] font-bold text-primary-foreground">✓</span>}
              </button>
            ))}
            {items.length < MAX_STORY_ITEMS && <button type="button" onClick={() => gallery.current?.click()} aria-label="Add another photo or video" className="flex h-14 w-9 shrink-0 items-center justify-center rounded-md border border-dashed border-border"><Plus className="h-4 w-4" /></button>}
            <button type="button" onClick={() => removeItem(sel)} disabled={posting} className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-muted px-3 text-[11px] font-bold text-destructive"><Trash2 className="h-3.5 w-3.5" />Remove part</button>
          </div>

          {/* toolbar */}
          <div className="flex items-stretch gap-1 border-t border-border/70 px-2 py-1.5" role="toolbar" aria-label="Story tools">
            <button type="button" onClick={() => { setPanel(null); setArmed(null); addTextAt(50, 40); }} className={`${tool} bg-muted`}><Type className="h-5 w-5" />Text</button>
            <button type="button" aria-pressed={panel === "stickers"} onClick={() => { if (editing !== null) commitEdit(); setSelected(null); setPanel((p) => (p === "stickers" ? null : "stickers")); if (panel === "stickers") setArmed(null); }} className={`${tool} ${panel === "stickers" ? "bg-primary text-primary-foreground" : "bg-muted"}`}><Smile className="h-5 w-5" />Stickers</button>
            <button type="button" aria-pressed={panel === "draw"} onClick={() => { if (editing !== null) commitEdit(); setSelected(null); setArmed(null); setPanel((p) => (p === "draw" ? null : "draw")); }} className={`${tool} ${panel === "draw" ? "bg-primary text-primary-foreground" : "bg-muted"}`}><Brush className="h-5 w-5" />Draw</button>
            <button type="button" aria-pressed={panel === "bg"} onClick={() => { if (editing !== null) commitEdit(); setSelected(null); setArmed(null); setPanel((p) => (p === "bg" ? null : "bg")); }} className={`${tool} ${panel === "bg" ? "bg-primary text-primary-foreground" : "bg-muted"}`}><Palette className="h-5 w-5" />Background</button>
            <button type="button" onClick={() => gallery.current?.click()} disabled={items.length >= MAX_STORY_ITEMS} className={`${tool} bg-muted disabled:opacity-40`}><ImagePlus className="h-5 w-5" />Upload</button>
          </div>
        </>)}

        {/* share sheet */}
        {share && cur && (
          <div className="absolute inset-0 z-20 flex items-end bg-background/70 backdrop-blur-sm" onClick={() => !posting && setShare(false)}>
            <div onClick={(e) => e.stopPropagation()} className="max-h-full w-full space-y-3 overflow-y-auto rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] ring-1 ring-border" role="group" aria-label="Share story">
              <div className="flex items-center justify-between"><p className="font-black">Share story</p><button type="button" aria-label="Back to editing" disabled={posting} onClick={() => setShare(false)} className={icon}><X className="h-5 w-5" /></button></div>
              <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={300} disabled={posting} placeholder="Caption (optional)" className="min-h-11 w-full rounded-xl bg-input px-3 text-sm outline-hidden" />
              <div>
                <p className="mb-1 text-xs font-bold">Who can see this</p>
                <div className="grid grid-cols-3 gap-2">
                  {VIS.map(({ v, icon: Icon, label }) => <button key={v} type="button" aria-pressed={visibility === v} disabled={posting} onClick={() => setVisibility(v)} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold ${visibility === v ? "bg-primary text-primary-foreground" : "bg-muted"}`}><Icon className="h-4 w-4" />{label}</button>)}
                </div>
              </div>
              {(posting || items.some((i) => i.status === "done")) && (
                <div role="status" aria-live="polite" className="space-y-1.5 rounded-xl bg-muted p-3" data-testid="story-progress">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="flex items-center gap-2">{posting && <Loader2 className="h-4 w-4 animate-spin text-primary" />}{working ? `${items.length > 1 ? `Part ${items.indexOf(working) + 1} of ${items.length}: ` : ""}${working.stage}${working.stage.startsWith("Uploading") ? ` ${Math.round(working.progress * 100)}%` : ""}` : `${items.filter((i) => i.status === "done").length} of ${items.length} posted`}</span>
                    <span className="tabular-nums">{Math.round(overall * 100)}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(overall * 100)}><div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round(overall * 100)}%` }} /></div>
                </div>
              )}
              {!posting && failedParts.length > 0 && (
                <div role="alert" className="space-y-1 rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs">
                  <p className="flex items-center gap-1.5 font-bold text-destructive"><AlertTriangle className="h-4 w-4" />Not everything was posted. Your edits are still here.</p>
                  {failedParts.map((f) => <p key={f.id} className="text-muted-foreground">Part {items.indexOf(f) + 1}: {f.error}</p>)}
                </div>
              )}
              <button type="button" onClick={() => void post()} disabled={posting || !items.some((i) => i.status === "ready" || i.status === "failed")} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-black text-primary-foreground disabled:opacity-50">
                {posting ? <><Loader2 className="h-4 w-4 animate-spin" />Posting {Math.round(overall * 100)}%</> : failedParts.some((f) => f.status === "failed") ? <><RotateCw className="h-4 w-4" />Try again</> : `Post story${items.length > 1 ? ` (${items.length} parts)` : ""}`}
              </button>
              <p className="text-center text-[11px] text-muted-foreground">Disappears after 24 hours unless saved to a highlight</p>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
