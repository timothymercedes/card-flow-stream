import { StorageImage } from '@/components/StorageMedia';
import { useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { OwnerStoreSharing } from "@/components/OwnerStoreSharing";
import { StoreImageField } from "./StoreImageField";
import {
  ALIGNMENTS, BACKGROUND_STYLES, BUTTON_STYLES, CARD_STYLES, COLOR_KEYS, COLOR_LABEL, FONTS, FONT_LABEL, LOGO_SHAPES, LOGO_SIZES, MAX_COLLECTIONS, MAX_COLLECTION_ITEMS, MAX_FEATURED,
  PALETTES, PLACEMENTS, SOCIAL_PLATFORMS, STORE_SECTION_LABEL, TEMPLATES, applyPalette, applyTemplate, isHexColor, logoRadius, moveItem, moveSection, shownColors,
  type StoreCollection, type StoreDraft, type StoreIdentity, type StoreLook,
} from "@/lib/storeAppearance";
import type { EligibleListing } from "@/lib/storeAppearance.server";
import { tx } from "@/lib/phase2Text";
import { WallpaperControls } from "@/components/WallpaperControls";

export const PANELS = ["identity", "media", "colors", "layout", "featured", "collections", "announcements", "social", "settings"] as const;
export type PanelKey = typeof PANELS[number];
export const PANEL_LABEL: Record<PanelKey, string> = {
  identity: "Store Identity", media: "Logo & Banner", colors: "Colors & Appearance", layout: "Layout & Sections", featured: "Featured Products",
  collections: "Store Collections", announcements: "Announcements", social: "Social Links", settings: "Store Settings",
};
export type PanelProps = {
  draft: StoreDraft; published: StoreDraft; listings: EligibleListing[]; userId: string; shopName: string; username: string; publishedAt: string | null;
  setLook: (patch: Partial<StoreLook>) => void; setIdentity: (patch: Partial<StoreIdentity>) => void;
  tryTemplate: string | null; onTryTemplate: (id: string | null) => void; onApplyTemplate: (id: string) => void;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="space-y-3 rounded-xl border border-border bg-card/60 p-4"><div><h3 className="text-sm font-bold text-primary">{tx(title)}</h3>{note && <p className="mt-0.5 text-xs text-muted-foreground">{tx(note)}</p>}</div>{children}</section>;
}
function Choice<T extends string>({ label, value, options, onChange, names }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; names?: Record<string, string> }) {
  return (
    <div role="radiogroup" aria-label={tx(label)} className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{tx(label)}</p>
      <div className="flex flex-wrap gap-1.5">{options.map(o => <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${value === o ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-primary/60"}`}>{tx(names?.[o] ?? cap(o))}</button>)}</div>
    </div>
  );
}
function Range({ label, value, min, max, step = 1, unit = "", onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return <label className="block text-xs font-medium text-muted-foreground"><span className="flex justify-between"><span>{tx(label)}</span><span aria-hidden className="text-foreground">{value}{unit}</span></span><input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className="mt-1 w-full accent-[var(--primary)]" /></label>;
}
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-1.5">
      <input type="color" aria-label={`${tx(label)}: ${tx("colour picker")}`} value={value} onChange={e => { setTyped(null); onChange(e.target.value); }} className="h-9 w-10 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
      <span className="min-w-0 flex-1 truncate text-xs font-semibold">{tx(label)}</span>
      <input aria-label={`${tx(label)}: HEX`} value={typed ?? value} maxLength={7} spellCheck={false} onChange={e => { const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`; setTyped(v); if (isHexColor(v)) onChange(v.toLowerCase()); }} onBlur={() => setTyped(null)}
        className={`h-9 w-[5.5rem] rounded-md border bg-card px-2 font-mono text-xs uppercase ${typed && !isHexColor(typed) ? "border-destructive" : "border-border"}`} />
    </div>
  );
}
/** Drag and drop on desktop, arrows for touch and keyboard: both reorder the same list. */
function Reorder<T>({ items, id, onMove, render, label }: { items: T[]; id: (t: T) => string; onMove: (from: number, to: number) => void; render: (t: T, i: number) => ReactNode; label: (t: T) => string }) {
  const from = useRef<number | null>(null); const [over, setOver] = useState<number | null>(null);
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={id(t)} draggable onDragStart={e => { from.current = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id(t)); }} onDragOver={e => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(o => o === i ? null : o)}
          onDrop={e => { e.preventDefault(); if (from.current != null) onMove(from.current, i); from.current = null; setOver(null); }} onDragEnd={() => { from.current = null; setOver(null); }}
          className={`flex items-center gap-2 rounded-lg border bg-background p-2 ${over === i ? "border-primary" : "border-border"}`}>
          <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">{render(t, i)}</div>
          <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={i === 0} aria-label={tx("Move {{name}} up", { name: label(t) })} onClick={() => onMove(i, i - 1)}><ArrowUp /></Button>
          <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={i === items.length - 1} aria-label={tx("Move {{name}} down", { name: label(t) })} onClick={() => onMove(i, i + 1)}><ArrowDown /></Button>
        </li>
      ))}
    </ul>
  );
}
function ListingPicker({ listings, chosen, max, onToggle }: { listings: EligibleListing[]; chosen: string[]; max: number; onToggle: (id: string) => void }) {
  if (!listings.length) return <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">{tx("You have no active listings yet.")} <Link to="/sell" className="font-semibold text-primary">{tx("Create a listing")}</Link></p>;
  return (
    <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1">
      {listings.map(l => { const on = chosen.includes(l.id); return (
        <button key={l.id} type="button" aria-pressed={on} disabled={!on && chosen.length >= max} onClick={() => onToggle(l.id)} title={l.title} className={`relative overflow-hidden rounded-lg border text-left disabled:opacity-40 ${on ? "border-primary ring-1 ring-primary" : "border-border"}`}>
          <span className="block aspect-square bg-muted">{l.image_url && <StorageImage src={l.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />}</span>
          <span className="block truncate px-1.5 py-1 text-[11px] font-medium">{l.title}</span>
          {on && <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-3" /></span>}
        </button>); })}
    </div>
  );
}
const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

export function StoreEditorPanel({ panel, ...p }: PanelProps & { panel: PanelKey }) {
  const { draft, published, listings, setLook, setIdentity } = p; const look = draft.look, id = draft.identity;
  const [newName, setNewName] = useState(""); const [openCollection, setOpenCollection] = useState<string | null>(null);
  const title = (lid: string) => listings.find(l => l.id === lid)?.title ?? tx("Listing");
  const setCollections = (collections: StoreCollection[]) => setLook({ collections });
  const patchCollection = (cid: string, patch: Partial<StoreCollection>) => setCollections(look.collections.map(c => c.id === cid ? { ...c, ...patch } : c));

  if (panel === "identity") return (<>
    <Group title="Store name" note="Your shop name follows the existing one-change rule and is managed in Settings.">
      <div className="flex items-center justify-between gap-3"><p className="min-w-0 truncate text-base font-bold">{p.shopName || `${p.username}’s Shop`}</p><Button size="sm" variant="outline" asChild><Link to="/settings">{tx("Manage shop name")}</Link></Button></div>
      <p className="text-xs text-muted-foreground">@{p.username}</p>
    </Group>
    <Group title="Store description" note="Shown in About the store and on the About tab.">
      <textarea aria-label={tx("Store description")} value={id.bio} maxLength={280} rows={4} onChange={e => setIdentity({ bio: e.target.value })} className={inputClass} />
      <p className="text-right text-xs text-muted-foreground">{id.bio.length}/280</p>
    </Group>
    <Group title="Store templates" note="Preview a template before applying it. Your products, reviews, followers, words and collections are never changed.">
      <div className="grid grid-cols-2 gap-2">{TEMPLATES.map(t => { const c = t.look.colors; const trying = p.tryTemplate === t.id; return (
        <div key={t.id} className={`overflow-hidden rounded-lg border ${trying ? "border-primary ring-1 ring-primary" : "border-border"}`}>
          <button type="button" aria-pressed={trying} aria-label={tx("Preview the {{name}} template", { name: t.label })} onClick={() => p.onTryTemplate(trying ? null : t.id)} className="block w-full text-left">
            <span className="block h-14 p-2" style={{ background: t.look.background.style === "gradient" ? `linear-gradient(${t.look.background.angle}deg, ${t.look.background.from}, ${t.look.background.to})` : c.background }}>
              <span className="block h-2 w-10 rounded-full" style={{ background: c.text }} /><span className="mt-1.5 flex gap-1">{[c.primary, c.button, c.accent].map((x, i) => <span key={i} className="size-4 rounded" style={{ background: x, borderRadius: t.look.buttons === "pill" ? 999 : 3 }} />)}</span>
            </span>
            <span className="block px-2 pt-1.5 text-xs font-bold">{t.label}{JSON.stringify(applyTemplate(look, t.id)) === JSON.stringify(look) && <span className="ml-1 text-primary">· {tx("in use")}</span>}</span>
            <span className="block px-2 pb-2 text-[11px] leading-snug text-muted-foreground">{tx(t.blurb)}</span>
          </button>
          {trying && <div className="flex gap-1 border-t border-border p-1.5"><Button size="sm" className="h-8 flex-1" onClick={() => p.onApplyTemplate(t.id)}>{tx("Apply")}</Button><Button size="sm" variant="ghost" className="h-8" onClick={() => p.onTryTemplate(null)}>{tx("Cancel")}</Button></div>}
        </div>); })}</div>
    </Group>
  </>);

  if (panel === "media") return (<>
    <Group title="Store logo">
      <StoreImageField label={tx("Logo")} hint={tx("Square picture")} value={id.logo} original={published.identity.logo} ratio={1} name="store-logo" width={800} userId={p.userId} round={logoRadius(look.logo.shape)} onChange={logo => setIdentity({ logo })} />
      <Choice label="Logo shape" value={look.logo.shape} options={LOGO_SHAPES} names={{ rounded: "Rounded square" }} onChange={shape => setLook({ logo: { ...look.logo, shape } })} />
      <Choice label="Logo size" value={look.logo.size} options={LOGO_SIZES} onChange={size => setLook({ logo: { ...look.logo, size } })} />
      <Choice label="Logo placement" value={look.logo.placement} options={PLACEMENTS} onChange={placement => setLook({ logo: { ...look.logo, placement } })} />
    </Group>
    <Group title="Store banner" note="Keep important words and logos near the middle: phones show a shorter banner.">
      <StoreImageField label={tx("Banner")} hint={tx("Wide picture, 3:1")} value={id.banner} original={published.identity.banner} ratio={3} name="banner" width={1800} userId={p.userId} onChange={banner => setIdentity({ banner })} />
      <Range label="Banner height" value={look.banner.height} min={140} max={420} step={10} unit="px" onChange={height => setLook({ banner: { ...look.banner, height } })} />
      <Range label="Banner position (top to bottom)" value={look.banner.focal} min={0} max={100} unit="%" onChange={focal => setLook({ banner: { ...look.banner, focal } })} />
    </Group>
  </>);

  if (panel === "colors") { const notes = shownColors(look).notes; return (<>
    <Group title="Photographic wallpaper" note="A full-page photograph behind your logo, banner, description, tabs and products. Shoppers see it only after publishing.">
      <WallpaperControls value={look.wallpaper} onChange={wallpaper => setLook({ wallpaper })} userId={p.userId} bucket="listing-images" scope="store" />
    </Group>
    <Group title="Colour palettes" note="Every palette has been checked for readable text.">
      <div className="grid grid-cols-2 gap-2">{PALETTES.map(pl => { const on = COLOR_KEYS.every(k => look.colors[k] === pl.colors[k]); return (
        <button key={pl.id} type="button" aria-pressed={on} onClick={() => setLook(applyPalette(look, pl.id))} className={`rounded-lg border p-2 text-left ${on ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/60"}`}>
          <span className="flex h-6 overflow-hidden rounded">{[pl.colors.background, pl.colors.secondary, pl.colors.primary, pl.colors.button, pl.colors.accent, pl.colors.text].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</span>
          <span className="mt-1 block text-xs font-semibold">{tx(pl.label)}</span>
        </button>); })}</div>
    </Group>
    <Group title="Custom colours" note="Pick a colour or type a HEX value such as #D4AF37.">
      <div className="grid gap-2">{COLOR_KEYS.map(k => <ColorField key={k} label={COLOR_LABEL[k]} value={look.colors[k]} onChange={v => setLook({ colors: { ...look.colors, [k]: v } })} />)}</div>
      {notes.map(n => <p key={n.key} role="status" className="rounded-lg border border-primary/40 bg-primary/10 p-2 text-xs">{tx("{{name}} is hard to read on your background, so shoppers will see it as {{to}} instead.", { name: tx(COLOR_LABEL[n.key]), to: n.to.toUpperCase() })}</p>)}
    </Group>
    <Group title="Store background">
      <Choice label="Background style" value={look.background.style} options={look.background.image ? BACKGROUND_STYLES : BACKGROUND_STYLES.filter(s => s !== "image")} names={{ plain: "Solid colour", gradient: "Gradient", image: "Picture" }} onChange={style => setLook({ background: { ...look.background, style } })} />
      {look.background.style === "gradient" && <div className="grid gap-2"><ColorField label="Gradient start" value={look.background.from} onChange={from => setLook({ background: { ...look.background, from } })} /><ColorField label="Gradient end" value={look.background.to} onChange={to => setLook({ background: { ...look.background, to } })} /><Range label="Gradient direction" value={look.background.angle} min={0} max={360} step={5} unit="°" onChange={angle => setLook({ background: { ...look.background, angle } })} /></div>}
      <StoreImageField label={tx("Background picture")} hint={tx("Softened so text stays readable")} value={look.background.image} original={published.look.background.image} ratio={16 / 9} name="store-bg" width={1600} userId={p.userId} onChange={image => setLook({ background: { ...look.background, image, style: image ? "image" : look.background.style === "image" ? "plain" : look.background.style } })} />
    </Group>
    <Group title="Typography and styles">
      <Choice label="Font style" value={look.font} options={FONTS} names={FONT_LABEL} onChange={font => setLook({ font })} />
      <Choice label="Button style" value={look.buttons} options={BUTTON_STYLES} onChange={buttons => setLook({ buttons })} />
      <Choice label="Product card style" value={look.cards} options={CARD_STYLES} onChange={cards => setLook({ cards })} />
    </Group>
  </>); }

  if (panel === "layout") return (<>
    <Group title="Sections" note="Drag to reorder, or use the arrows. Hiding a section keeps everything in it. Shop, Reviews, About and all buying and reporting tools always stay available.">
      <Reorder items={look.sections} id={s => s.key} label={s => tx(STORE_SECTION_LABEL[s.key])} onMove={(a, b) => setLook({ sections: moveSection(look.sections, a, b) })} render={s => (
        <label className="flex items-center justify-between gap-2"><span className={`min-w-0 truncate text-sm font-medium ${s.on ? "" : "text-muted-foreground line-through"}`}>{tx(STORE_SECTION_LABEL[s.key])}</span>
          <Switch checked={s.on} aria-label={tx("Show {{name}}", { name: tx(STORE_SECTION_LABEL[s.key]) })} onCheckedChange={on => setLook({ sections: look.sections.map(x => x.key === s.key ? { ...x, on } : x) })} /></label>)} />
      <p className="text-xs text-muted-foreground">{tx("Recently sold is visible only to you for now; shoppers cannot see a store's sold items yet.")}</p>
    </Group>
    <Group title="Alignment and spacing">
      <Choice label="Store alignment" value={look.align} options={ALIGNMENTS} onChange={align => setLook({ align })} />
      <Range label="Identity spacing" value={look.spacing} min={12} max={32} unit="px" onChange={spacing => setLook({ spacing })} />
    </Group>
  </>);

  if (panel === "featured") return (<>
    <Group title="Featured products" note="Choose up to six of your active listings. They stay ordinary listings: nothing is copied.">
      <ListingPicker listings={listings} chosen={id.featured} max={MAX_FEATURED} onToggle={lid => setIdentity({ featured: id.featured.includes(lid) ? id.featured.filter(x => x !== lid) : [...id.featured, lid] })} />
      <p className="text-xs text-muted-foreground">{tx("{{count}} of {{max}} chosen", { count: id.featured.length, max: MAX_FEATURED })}</p>
    </Group>
    {id.featured.length > 0 && <Group title="Order"><Reorder items={id.featured} id={x => x} label={title} onMove={(a, b) => setIdentity({ featured: moveItem(id.featured, a, b) })} render={x => <span className="block truncate text-sm">{title(x)}</span>} /></Group>}
  </>);

  if (panel === "collections") return (<>
    <Group title="New collection" note="Group your listings under a name of your choice.">
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const name = newName.trim().slice(0, 40); if (!name || look.collections.length >= MAX_COLLECTIONS) return; const cid = `c-${crypto.randomUUID().slice(0, 8)}`; setCollections([...look.collections, { id: cid, name, cover: null, items: [] }]); setNewName(""); setOpenCollection(cid); }}>
        <input aria-label={tx("Collection name")} value={newName} maxLength={40} placeholder={tx("For example: Graded cards")} onChange={e => setNewName(e.target.value)} className={inputClass} />
        <Button type="submit" disabled={!newName.trim() || look.collections.length >= MAX_COLLECTIONS}><Plus />{tx("Add")}</Button>
      </form>
    </Group>
    {look.collections.length > 0 && <Group title="Your collections">
      <Reorder items={look.collections} id={c => c.id} label={c => c.name} onMove={(a, b) => setCollections(moveItem(look.collections, a, b))} render={c => (
        <button type="button" aria-expanded={openCollection === c.id} onClick={() => setOpenCollection(openCollection === c.id ? null : c.id)} className="block w-full truncate text-left text-sm font-semibold">{c.name} <span className="font-normal text-muted-foreground">· {tx("{{count}} items", { count: c.items.length })}</span></button>)} />
      {look.collections.filter(c => c.id === openCollection).map(c => (
        <div key={c.id} className="space-y-3 rounded-lg border border-primary/40 p-3">
          <label className="block text-xs font-medium text-muted-foreground">{tx("Name")}<input value={c.name} maxLength={40} onChange={e => patchCollection(c.id, { name: e.target.value })} onBlur={e => { if (!e.target.value.trim()) patchCollection(c.id, { name: tx("Collection") }); }} className={`${inputClass} mt-1`} /></label>
          <div><p className="mb-1 text-xs font-medium text-muted-foreground">{tx("Products in this collection")}</p><ListingPicker listings={listings} chosen={c.items} max={MAX_COLLECTION_ITEMS} onToggle={lid => { const items = c.items.includes(lid) ? c.items.filter(x => x !== lid) : [...c.items, lid]; patchCollection(c.id, { items, cover: c.cover && items.includes(c.cover) ? c.cover : null }); }} /></div>
          {c.items.length > 0 && <label className="block text-xs font-medium text-muted-foreground">{tx("Cover picture")}<select value={c.cover ?? ""} onChange={e => patchCollection(c.id, { cover: e.target.value || null })} className={`${inputClass} mt-1`}><option value="">{tx("First product")}</option>{c.items.map(x => <option key={x} value={x}>{title(x)}</option>)}</select></label>}
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setCollections(look.collections.filter(x => x.id !== c.id)); setOpenCollection(null); }}><Trash2 />{tx("Delete collection")}</Button>
          <p className="text-xs text-muted-foreground">{tx("Deleting a collection never deletes its listings.")}</p>
        </div>))}
    </Group>}
  </>);

  if (panel === "announcements") return (<>
    <Group title="Welcome message" note="A short greeting at the top of your store.">
      <textarea aria-label={tx("Welcome message")} value={look.welcome} maxLength={240} rows={3} onChange={e => setLook({ welcome: e.target.value })} className={inputClass} /><p className="text-right text-xs text-muted-foreground">{look.welcome.length}/240</p>
    </Group>
    <Group title="Store announcement" note="For sales, shipping notes or show times. Leave empty to hide it.">
      <textarea aria-label={tx("Store announcement")} value={look.announcement} maxLength={200} rows={3} onChange={e => setLook({ announcement: e.target.value })} className={inputClass} /><p className="text-right text-xs text-muted-foreground">{look.announcement.length}/200</p>
    </Group>
  </>);

  if (panel === "social") return (
    <Group title="Social links" note="Enter a full link or just your handle.">
      {SOCIAL_PLATFORMS.map(pf => <label key={pf} className="block text-xs font-medium capitalize text-muted-foreground">{pf}<input aria-label={`${pf} ${tx("link")}`} value={id.social[pf] ?? ""} maxLength={300} placeholder={pf === "website" ? "https://" : "@"} onChange={e => { const social = { ...id.social }; if (e.target.value) social[pf] = e.target.value; else delete social[pf]; setIdentity({ social }); }} className={`${inputClass} mt-1 normal-case`} /></label>)}
    </Group>
  );

  return (<>
    <Group title="Store link and QR code"><OwnerStoreSharing profile={{ id: p.userId, username: p.username, shop_name: p.shopName, is_seller: true, seller_status: "approved" }} /></Group>
    <Group title="Publishing" note="Save Draft keeps your changes private (they are also saved as you work). Preview shows them exactly as shoppers would see them. Shoppers see them only after you press Publish Changes.">
      <p className="text-sm">{p.publishedAt ? tx("Last published {{when}}", { when: new Date(p.publishedAt).toLocaleString() }) : tx("This store still uses the standard PullBid Live look.")}</p>
    </Group>
    <Group title="More store tools"><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" asChild><Link to="/store">{tx("Seller Hub")}</Link></Button><Button size="sm" variant="outline" asChild><Link to="/my-listings">{tx("Manage listings")}</Link></Button><Button size="sm" variant="outline" asChild><Link to="/settings">{tx("Account settings")}</Link></Button></div></Group>
  </>);
}
