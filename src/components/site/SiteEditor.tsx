// Customize PullBid Live: the Owner's editor for the company presentation of the website. Every save and publish goes
// through the Owner-only server steps; this screen never writes to the database itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, History, Lock, Monitor, Pencil, Plus, RotateCcw, Save, Send, Smartphone, Tablet, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { StorageImage } from "@/components/StorageMedia";
import { GateMessage } from "@/components/founders/founderUi";
import { brandHeaderLogo, BRAND_HEADER_LOGO_SIZE } from "@/lib/brand";
import { easternTime } from "@/lib/founderStatement";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { STORE_BANNER_BUCKET, brandingImageExtension } from "@/lib/storefrontPresentation";
import { getSiteEditorFn, getSiteVersionFn, publishSiteContentFn, resetSiteDraftFn, restoreSiteVersionFn, saveSiteDraftFn } from "@/lib/siteContent.functions";
import { DEFAULT_SITE_CONTENT, PAGE_SLUGS, REQUIRED_LINK_KEYS, SOCIAL_LABEL, SOCIAL_PLATFORMS, moveItem, normalizeSiteContent, safeLink, safeSocial, sameContent, type SiteContent, type SocialPlatform } from "@/lib/siteContent";
import { SiteAnnouncement } from "./SiteAnnouncement";
import { SiteFooter } from "./SiteFooter";
import { SitePageView } from "./SitePageView";

type Area = "brand" | "announcement" | "footer" | "pages" | "contact" | "history";
const AREAS: readonly { key: Area; label: string }[] = [
  { key: "brand", label: "Header & brand" }, { key: "announcement", label: "Announcement" }, { key: "footer", label: "Footer" },
  { key: "pages", label: "Company pages" }, { key: "contact", label: "Contact & social" }, { key: "history", label: "Version history" },
];
const DEVICES = [{ key: "phone", label: "Phone", width: 390, icon: Smartphone }, { key: "tablet", label: "Tablet", width: 768, icon: Tablet }, { key: "desktop", label: "Computer", width: 1180, icon: Monitor }] as const;
const EVENT: Record<string, string> = { draft_saved: "Draft saved", draft_reset: "Draft discarded", published: "Published", restored: "Earlier version restored" };
const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-hidden focus-visible:border-primary sm:text-sm";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-sm font-semibold">{label}</span>{children}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</label>;
}
function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} title={label}
    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${checked ? "border-primary/50 text-primary" : "border-border text-muted-foreground"} disabled:opacity-60`}>
    {disabled ? <Lock className="h-4 w-4" aria-hidden="true" /> : checked ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}</button>;
}
/** Up and down buttons beside every draggable row, so ordering also works by touch and keyboard. */
function Mover({ index, count, name, onMove }: { index: number; count: number; name: string; onMove: (to: number) => void }) {
  const b = "flex h-11 w-9 items-center justify-center rounded-lg border border-border disabled:opacity-40";
  return <span className="flex shrink-0 gap-1"><button type="button" className={b} disabled={index === 0} aria-label={`Move ${name} up`} onClick={() => onMove(index - 1)}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
    <button type="button" className={b} disabled={index === count - 1} aria-label={`Move ${name} down`} onClick={() => onMove(index + 1)}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button></span>;
}

export function SiteEditor() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const load = useServerFn(getSiteEditorFn), saveFn = useServerFn(saveSiteDraftFn), publishFn = useServerFn(publishSiteContentFn), resetFn = useServerFn(resetSiteDraftFn), restoreFn = useServerFn(restoreSiteVersionFn), versionFn = useServerFn(getSiteVersionFn);
  const state = useQuery({ queryKey: ["site-editor"], queryFn: () => load(), retry: false, staleTime: Infinity });
  const [work, setWork] = useState<SiteContent | null>(null);
  const [saved, setSaved] = useState<SiteContent | null>(null);
  const [area, setArea] = useState<Area>("brand");
  const [device, setDevice] = useState<(typeof DEVICES)[number]["key"]>("phone");
  const [showPreview, setShowPreview] = useState(false);
  const [slug, setSlug] = useState(PAGE_SLUGS[0]!);
  const [ask, setAsk] = useState<null | { kind: "publish" } | { kind: "reset" } | { kind: "restore"; version: number }>(null);
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState<{ version: number; content: SiteContent } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [newLink, setNewLink] = useState<Record<string, { label: string; to: string }>>({});
  const drag = useRef<{ col: number; link?: number } | null>(null);

  const adopt = (d: NonNullable<typeof state.data>) => { const c = d.draft ?? d.published; setWork(c); setSaved(c); qc.setQueryData(["site-editor"], d); void qc.invalidateQueries({ queryKey: ["site-content"] }); };
  useEffect(() => { if (state.data && !work) { const c = state.data.draft ?? state.data.published; setWork(c); setSaved(c); } }, [state.data, work]);
  const dirty = !!work && !!saved && !sameContent(work, saved);
  useBlocker({ shouldBlockFn: () => dirty && !window.confirm("You have unsaved changes. Leave without saving?"), enableBeforeUnload: () => dirty });

  const fail = (e: unknown) => toast.error(e instanceof Error && e.message ? e.message : "The change could not be saved. Please try again.");
  const save = useMutation({ mutationFn: (c: SiteContent) => saveFn({ data: { content: c } }), onSuccess: (d) => { adopt(d); toast.success("Draft saved. Visitors still see the published version."); }, onError: fail });
  const publish = useMutation({ mutationFn: (c: SiteContent) => publishFn({ data: { content: c, ...(note.trim() ? { note: note.trim() } : {}) } }), onSuccess: (d) => { adopt(d); setNote(""); toast.success(`Published as version ${d.publishedVersion}. The website now shows it.`); }, onError: fail });
  const reset = useMutation({ mutationFn: () => resetFn(), onSuccess: (d) => { adopt(d); toast.success("Changes discarded. The editor shows the published version."); }, onError: fail });
  const restore = useMutation({ mutationFn: (version: number) => restoreFn({ data: { version } }), onSuccess: (d) => { adopt(d); setViewing(null); toast.success(`Restored. It is now published as version ${d.publishedVersion}.`); }, onError: fail });
  const busy = save.isPending || publish.isPending || reset.isPending || restore.isPending;

  const shown = useMemo(() => (viewing ? viewing.content : work ? normalizeSiteContent(work) : null), [viewing, work]);
  if (state.isError) return <GateMessage error={state.error} />;
  if (state.isPending || !work || !shown) return <p role="status" className="py-10 text-center text-sm text-muted-foreground">Opening the website editor…</p>;
  const d = state.data;
  if (!d.owner) return <GateMessage error={new Error("Owner access required.")} />;
  const set = (fn: (c: SiteContent) => void) => setWork((c) => { const next = structuredClone(c!); fn(next); return next; });
  const cols = work.footer.columns;
  const publishedSame = d.publishedVersion !== null && sameContent(normalizeSiteContent(work), d.published);

  async function pickLogo(file: File | undefined) {
    if (!file || !user) return;
    try {
      const ext = brandingImageExtension(file);
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose a logo up to 2 MB.");
      setUploading(true);
      const path = `${user.id}/site-logo-${crypto.randomUUID()}.${ext}`;
      const { error } = await managedStorageUpload(STORE_BANNER_BUCKET, path, file, { contentType: file.type, label: "Website logo" });
      if (error) throw new Error(error.message);
      const url = supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl;
      set((c) => { c.brand.logoUrl = url; });
    } catch (e) { fail(e); } finally { setUploading(false); }
  }
  function dropOn(col: number, link?: number) {
    const from = drag.current; drag.current = null;
    if (!from) return;
    if (from.link === undefined && link === undefined) set((c) => { c.footer.columns = moveItem(c.footer.columns, from.col, col); });
    else if (from.link !== undefined) set((c) => {
      const source = c.footer.columns[from.col], target = c.footer.columns[col];
      if (!source || !target) return;
      if (from.col === col && link !== undefined) { source.links = moveItem(source.links, from.link!, link); return; }
      const [moved] = source.links.splice(from.link!, 1);
      if (moved) target.links.splice(link ?? target.links.length, 0, moved);
    });
  }
  function addLink(ci: number, key: string) {
    const draft = newLink[key], to = safeLink(draft?.to), label = draft?.label.trim();
    if (!label || !to) { toast.error("Give the link a name and a destination: a page of this website starting with /, or a full https:// address."); return; }
    set((c) => { c.footer.columns[ci]?.links.push({ key: `custom-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`, label, to, show: true }); });
    setNewLink((n) => ({ ...n, [key]: { label: "", to: "" } }));
  }
  const social = (p: SocialPlatform) => work.social.find((s) => s.platform === p)?.url ?? "";

  const editor = (
    <div className="space-y-4">
      {area === "brand" && (
        <section className="space-y-4" aria-label="Header and brand">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Website logo</p>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
              {work.brand.logoUrl ? <img src={work.brand.logoUrl} alt="Current website logo" className="h-16 w-auto max-w-[10rem] object-contain" /> : <StorageImage src={brandHeaderLogo} alt="Official PullBid Live logo" {...BRAND_HEADER_LOGO_SIZE} className="h-16 w-auto object-contain" />}
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-foreground/5"><Upload className="h-4 w-4" aria-hidden="true" />{uploading ? "Uploading…" : "Upload a logo"}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {work.brand.logoUrl && <Button type="button" variant="outline" className="min-h-11" onClick={() => set((c) => { c.brand.logoUrl = null; })}>Use the official logo</Button>}
            </div>
            <p className="text-xs text-muted-foreground">PNG, JPG or WebP up to 2 MB. This changes the logo in the top bar and footer of the website. App icons, emails and link previews keep the official artwork.</p>
          </div>
          <Field label="Company description" hint="Shown in the footer. Leave a blank line between paragraphs."><textarea className={field} rows={6} maxLength={700} value={work.brand.description} onChange={(e) => set((c) => { c.brand.description = e.target.value; })} /></Field>
          <Field label="Slogan" hint="Shown in the footer and on company pages."><input className={field} maxLength={120} value={work.brand.slogan} onChange={(e) => set((c) => { c.brand.slogan = e.target.value; })} /></Field>
          <Field label="Tagline" hint="Optional second line under the slogan. Leave empty to hide it."><input className={field} maxLength={120} value={work.brand.tagline} onChange={(e) => set((c) => { c.brand.tagline = e.target.value; })} /></Field>
        </section>
      )}
      {area === "announcement" && (
        <section className="space-y-4" aria-label="Announcement">
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={work.announcement.show} onChange={(e) => set((c) => { c.announcement.show = e.target.checked; })} />Show an announcement above the top bar</label>
          <Field label="Announcement text" hint="One short line, up to 160 characters."><input className={field} maxLength={160} value={work.announcement.text} onChange={(e) => set((c) => { c.announcement.text = e.target.value; })} /></Field>
          <Field label="“Learn more” destination (optional)" hint="A page of this website, such as /market, or a full https:// address.">
            <input className={field} maxLength={300} value={work.announcement.to} onChange={(e) => set((c) => { c.announcement.to = e.target.value; })} aria-invalid={!!work.announcement.to && !safeLink(work.announcement.to)} /></Field>
          {!!work.announcement.to && !safeLink(work.announcement.to) && <p role="alert" className="text-sm text-destructive">This destination is not accepted and will be left out.</p>}
        </section>
      )}
      {area === "footer" && (
        <section className="space-y-4" aria-label="Footer">
          <p className="text-sm text-muted-foreground">Drag a section or a link to reorder it, or use the arrows. Legal and safety links are locked: they can be renamed and moved, never hidden or removed.</p>
          {cols.map((col, ci) => {
            const locked = col.links.some((l) => REQUIRED_LINK_KEYS.includes(l.key)), nk = col.key, nl = newLink[nk] ?? { label: "", to: "" };
            return (
              <div key={col.key} className="rounded-xl border border-border bg-card" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); dropOn(ci); }}>
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-border p-2" draggable onDragStart={() => { drag.current = { col: ci }; }}>
                  <GripVertical className="h-5 w-5 cursor-grab text-muted-foreground" aria-hidden="true" />
                  <input aria-label={`Section title ${ci + 1}`} className={`${field} font-bold`} maxLength={40} value={col.title} onChange={(e) => set((c) => { c.footer.columns[ci]!.title = e.target.value; })} />
                  <Mover index={ci} count={cols.length} name={col.title} onMove={(to) => set((c) => { c.footer.columns = moveItem(c.footer.columns, ci, to); })} />
                  <Switch label={locked ? `${col.title} always shows because it holds a required link` : `Show ${col.title}`} checked={col.show || locked} disabled={locked} onChange={(v) => set((c) => { c.footer.columns[ci]!.show = v; })} />
                </div>
                <ul className="divide-y divide-border">
                  {col.links.map((l, li) => {
                    const req = REQUIRED_LINK_KEYS.includes(l.key), custom = l.key.startsWith("custom-");
                    return (
                      <li key={l.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 p-2" draggable onDragStart={(e) => { e.stopPropagation(); drag.current = { col: ci, link: li }; }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropOn(ci, li); }}>
                        <GripVertical className="h-5 w-5 cursor-grab text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0"><input aria-label={`Link name: ${l.label}`} className={field} maxLength={60} value={l.label} onChange={(e) => set((c) => { c.footer.columns[ci]!.links[li]!.label = e.target.value; })} />
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{req ? "Required · " : ""}{l.to}</span></span>
                        <Mover index={li} count={col.links.length} name={l.label} onMove={(to) => set((c) => { const x = c.footer.columns[ci]!; x.links = moveItem(x.links, li, to); })} />
                        {custom ? <button type="button" aria-label={`Remove ${l.label}`} className="flex h-11 w-11 items-center justify-center rounded-lg border border-border text-destructive" onClick={() => set((c) => { c.footer.columns[ci]!.links.splice(li, 1); })}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                          : <Switch label={req ? `${l.label} is required and always shows` : `Show ${l.label}`} checked={l.show || req} disabled={req} onChange={(v) => set((c) => { c.footer.columns[ci]!.links[li]!.show = v; })} />}
                      </li>
                    );
                  })}
                </ul>
                <div className="grid gap-2 border-t border-border p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <input aria-label={`New link name in ${col.title}`} placeholder="New link name" className={field} maxLength={60} value={nl.label} onChange={(e) => setNewLink((n) => ({ ...n, [nk]: { ...nl, label: e.target.value } }))} />
                  <input aria-label={`New link destination in ${col.title}`} placeholder="/page or https://…" className={field} maxLength={300} value={nl.to} onChange={(e) => setNewLink((n) => ({ ...n, [nk]: { ...nl, to: e.target.value } }))} />
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => addLink(ci, nk)}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add link</Button>
                </div>
              </div>
            );
          })}
          <Field label="Copyright line" hint="{year} always shows the current year."><input className={field} maxLength={160} value={work.footer.copyright} onChange={(e) => set((c) => { c.footer.copyright = e.target.value; })} /></Field>
        </section>
      )}
      {area === "pages" && (
        <section className="space-y-4" aria-label="Company pages">
          <Field label="Page"><select className={field} value={slug} onChange={(e) => setSlug(e.target.value)}>{PAGE_SLUGS.map((s) => <option key={s} value={s}>{work.pages[s]?.title ?? s}</option>)}</select></Field>
          <Field label="Title"><input className={field} maxLength={80} value={work.pages[slug]?.title ?? ""} onChange={(e) => set((c) => { c.pages[slug]!.title = e.target.value; })} /></Field>
          <Field label="Short description" hint="Shown in search results and link previews."><input className={field} maxLength={200} value={work.pages[slug]?.summary ?? ""} onChange={(e) => set((c) => { c.pages[slug]!.summary = e.target.value; })} /></Field>
          <Field label="Page text" hint="Blank line = new paragraph · start a line with “- ” for a list · “## ” for a heading · “> ” for a highlighted line. Buttons and fee figures are added by the website itself.">
            <textarea className={`${field} font-mono`} rows={16} maxLength={8000} value={work.pages[slug]?.body ?? ""} onChange={(e) => set((c) => { c.pages[slug]!.body = e.target.value; })} /></Field>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => set((c) => { c.pages[slug] = structuredClone(DEFAULT_SITE_CONTENT.pages[slug]!); })}><RotateCcw className="mr-1 h-4 w-4" aria-hidden="true" />Put back the original text of this page</Button>
          {["terms-of-service", "privacy-policy", "community-guidelines", "refund-policy"].includes(slug) && <p className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">This is the introduction only. The agreement itself is not edited here, so its earlier versions and members' acceptance records stay intact.</p>}
        </section>
      )}
      {area === "contact" && (
        <section className="space-y-4" aria-label="Contact and social">
          <Field label="Support email" hint="Shown on the Contact Us page."><input type="email" className={field} maxLength={120} value={work.contact.supportEmail} onChange={(e) => set((c) => { c.contact.supportEmail = e.target.value; })} /></Field>
          <Field label="Privacy email"><input type="email" className={field} maxLength={120} value={work.contact.privacyEmail} onChange={(e) => set((c) => { c.contact.privacyEmail = e.target.value; })} /></Field>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={work.footer.connectShow} onChange={(e) => set((c) => { c.footer.connectShow = e.target.checked; })} />Show the social accounts area in the footer</label>
          <Field label="Area title"><input className={field} maxLength={40} value={work.footer.connectTitle} onChange={(e) => set((c) => { c.footer.connectTitle = e.target.value; })} /></Field>
          <Field label="Area text"><textarea className={field} rows={3} maxLength={300} value={work.footer.connectText} onChange={(e) => set((c) => { c.footer.connectText = e.target.value; })} /></Field>
          <p className="text-sm text-muted-foreground">Official accounts only. Each address must be on that network's own website; anything else is left out. The area stays hidden while no account is entered.</p>
          {SOCIAL_PLATFORMS.map((p) => { const v = social(p), bad = !!v && !safeSocial(p, v); return (
            <Field key={p} label={SOCIAL_LABEL[p]} {...(bad ? { hint: "This is not an address on this network, so it will be left out." } : {})}>
              <input className={field} inputMode="url" placeholder="https://…" maxLength={300} value={v} aria-invalid={bad} onChange={(e) => set((c) => { const rest = c.social.filter((s) => s.platform !== p); c.social = e.target.value.trim() ? [...rest, { platform: p, url: e.target.value.trim() }] : rest; })} /></Field>
          ); })}
        </section>
      )}
      {area === "history" && (
        <section className="space-y-4" aria-label="Version history">
          <p className="text-sm text-muted-foreground">Every published version is kept permanently. Restoring one publishes it again as a new version; nothing is ever overwritten.</p>
          {d.versions.length === 0 && <p className="rounded-lg border border-border bg-card p-4 text-sm">Nothing has been published from this editor yet. The website shows the original approved text.</p>}
          <ul className="space-y-2">
            {d.versions.map((v) => (
              <li key={v.version} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border bg-card p-3">
                <span className="min-w-0"><span className="block text-sm font-bold">Version {v.version}{v.version === d.publishedVersion ? " · on the website now" : ""}</span>
                  <span className="block text-xs text-muted-foreground">{easternTime(v.publishedAt)} ET{v.restoredFrom ? ` · restored from version ${v.restoredFrom}` : ""}{v.note ? ` · ${v.note}` : ""}</span></span>
                <span className="flex flex-wrap justify-end gap-2">
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={async () => { try { setViewing({ version: v.version, content: await versionFn({ data: { version: v.version } }) }); setShowPreview(true); } catch (e) { fail(e); } }}>View</Button>
                  {v.version !== d.publishedVersion && <Button type="button" className="min-h-11" disabled={busy} onClick={() => setAsk({ kind: "restore", version: v.version })}>Restore</Button>}
                </span>
              </li>
            ))}
          </ul>
          {d.events.length > 0 && <div><h3 className="text-sm font-bold">Change history</h3><ul className="mt-2 divide-y divide-border text-sm">{d.events.map((e) => <li key={e.id} className="flex justify-between gap-3 py-2"><span>{EVENT[e.action] ?? e.action}{e.version ? ` · version ${e.version}` : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{easternTime(e.at)} ET</span></li>)}</ul></div>}
        </section>
      )}
    </div>
  );

  const width = DEVICES.find((x) => x.key === device)!.width;
  const preview = (
    <div className="space-y-3" data-testid="site-editor-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Preview size" className="inline-flex rounded-lg border border-border p-0.5">
          {DEVICES.map((x) => <button key={x.key} type="button" aria-pressed={device === x.key} onClick={() => setDevice(x.key)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${device === x.key ? "bg-primary/15 text-primary" : "text-muted-foreground"}`}><x.icon className="h-4 w-4" aria-hidden="true" />{x.label}</button>)}
        </div>
        {viewing && <span className="flex items-center gap-2 text-sm"><strong>Viewing version {viewing.version}</strong><Button type="button" variant="outline" className="min-h-11" onClick={() => setViewing(null)}>Back to my changes</Button></span>}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-muted/30 p-2">
        <div className="mx-auto overflow-hidden rounded-lg border border-border bg-background" style={{ width: `min(100%, ${width}px)`, minWidth: device === "desktop" ? undefined : undefined }}>
          <SiteAnnouncement content={shown} preview />
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">{shown.brand.logoUrl ? <img src={shown.brand.logoUrl} alt="" className="h-10 w-auto max-w-[9rem] object-contain" /> : <StorageImage src={brandHeaderLogo} alt="" {...BRAND_HEADER_LOGO_SIZE} className="h-10 w-auto object-contain" />}<span className="text-xs text-muted-foreground">Top bar</span></div>
          {area === "pages" && <div className="@container"><SitePageView slug={slug} content={shown} preview /></div>}
          <SiteFooter content={shown} preview />
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="site-editor">
      {!d.installed && <p role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">The editor's records have not been added to the database yet, so changes cannot be saved or published. You can still try the editor and the preview.</p>}
      <div className="sticky top-0 z-10 -mx-4 grid gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p className="min-w-0 text-xs text-muted-foreground" data-testid="site-editor-status">
          {dirty ? <strong className="text-warning">Unsaved changes. </strong> : d.draft ? <strong className="text-foreground">Draft saved, not published. </strong> : null}
          {d.draftUpdatedAt ? `Last edited ${easternTime(d.draftUpdatedAt)} ET. ` : ""}{d.publishedAt ? `Version ${d.publishedVersion} published ${easternTime(d.publishedAt)} ET.` : "Nothing published yet: the website shows the original approved text."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-11 lg:hidden" onClick={() => setShowPreview((v) => !v)}>{showPreview ? <><Pencil className="mr-1 h-4 w-4" aria-hidden="true" />Edit</> : <><Eye className="mr-1 h-4 w-4" aria-hidden="true" />Preview Changes</>}</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || !dirty || !d.installed} onClick={() => save.mutate(work)}><Save className="mr-1 h-4 w-4" aria-hidden="true" />{save.isPending ? "Saving…" : "Save as Draft"}</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={busy || (!dirty && !d.draft)} onClick={() => setAsk({ kind: "reset" })}><RotateCcw className="mr-1 h-4 w-4" aria-hidden="true" />Reset Changes</Button>
          <Button type="button" className="min-h-11" disabled={busy || !d.installed || publishedSame} onClick={() => setAsk({ kind: "publish" })}><Send className="mr-1 h-4 w-4" aria-hidden="true" />Publish Changes</Button>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className={`min-w-0 space-y-4 ${showPreview ? "hidden lg:block" : ""}`}>
          <label className="block lg:hidden"><span className="sr-only">Section to edit</span><select className={field} value={area} onChange={(e) => setArea(e.target.value as Area)}>{AREAS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
          <nav aria-label="Sections to edit" className="hidden flex-wrap gap-1 lg:flex">{AREAS.map((a) => <button key={a.key} type="button" aria-current={area === a.key ? "page" : undefined} onClick={() => setArea(a.key)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${area === a.key ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-foreground/5"}`}>{a.key === "history" && <History className="h-4 w-4" aria-hidden="true" />}{a.label}</button>)}</nav>
          {editor}
        </div>
        <div className={`min-w-0 ${showPreview ? "" : "hidden lg:block"}`}>{preview}</div>
      </div>
      <AlertDialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.kind === "publish" ? "Publish these changes?" : ask?.kind === "reset" ? "Discard your changes?" : `Restore version ${ask?.kind === "restore" ? ask.version : ""}?`}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.kind === "publish" ? "Every visitor and member will see this content within a few minutes. The current version stays in the history and can be restored." : ask?.kind === "reset" ? "Your unsaved changes and saved draft are removed. The editor goes back to the version on the website. Published versions are not affected." : "That version becomes the website's content again, as a new version. Your current draft is removed."}</AlertDialogDescription>
          </AlertDialogHeader>
          {ask?.kind === "publish" && <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note for the history (optional)" aria-label="Note for the history" />}
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={() => { const a = ask; setAsk(null); if (a?.kind === "publish") publish.mutate(work); else if (a?.kind === "reset") { if (d.installed && d.draft) reset.mutate(); else { setWork(saved); } } else if (a?.kind === "restore") restore.mutate(a.version); }}>
              {ask?.kind === "publish" ? "Publish Changes" : ask?.kind === "reset" ? "Discard" : "Restore"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
