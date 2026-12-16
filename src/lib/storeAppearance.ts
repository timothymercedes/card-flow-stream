/**
 * Store appearance: the one definition of what a store's design may contain. Everything read from the
 * database or from the editor passes normalizeLook, so member-written values never reach styles unchecked.
 */
import { normalizePageWallpaper, type PageWallpaper } from './pageWallpaper';

export const STORE_SECTION_KEYS = ['welcome', 'announcement', 'featured', 'collections', 'recent', 'popular', 'live', 'upcoming', 'sold', 'reviews', 'about', 'social'] as const;
export type StoreSectionKey = typeof STORE_SECTION_KEYS[number];
export const STORE_SECTION_LABEL: Record<StoreSectionKey, string> = {
  welcome: 'Welcome message', announcement: 'Store announcement', featured: 'Featured products', collections: 'Product collections',
  recent: 'Recently added products', popular: 'Popular products', live: 'Live now', upcoming: 'Upcoming live shows',
  sold: 'Recently sold', reviews: 'Customer reviews', about: 'About the store', social: 'Social links',
};
export const COLOR_KEYS = ['primary', 'secondary', 'accent', 'background', 'text', 'button', 'border'] as const;
export type ColorKey = typeof COLOR_KEYS[number];
export const COLOR_LABEL: Record<ColorKey, string> = { primary: 'Primary', secondary: 'Secondary', accent: 'Accent', background: 'Background', text: 'Text', button: 'Buttons', border: 'Borders' };
export type StoreColors = Record<ColorKey, string>;
export const FONTS = ['modern', 'editorial', 'classic', 'rounded'] as const;
export const FONT_LABEL: Record<typeof FONTS[number], string> = { modern: 'Modern', editorial: 'Editorial', classic: 'Classic serif', rounded: 'Rounded' };
export const BUTTON_STYLES = ['rounded', 'pill', 'square', 'outline'] as const;
export const CARD_STYLES = ['elevated', 'bordered', 'minimal', 'glass'] as const;
export const LOGO_SHAPES = ['circle', 'square', 'rounded'] as const;
export const LOGO_SIZES = ['small', 'medium', 'large'] as const;
export const PLACEMENTS = ['left', 'center', 'right'] as const;
export const BACKGROUND_STYLES = ['plain', 'gradient', 'image'] as const;
export const ALIGNMENTS = ['left', 'center'] as const;
export const SOCIAL_PLATFORMS = ['website', 'instagram', 'twitter', 'tiktok', 'youtube'] as const;
export const MAX_COLLECTIONS = 12, MAX_COLLECTION_ITEMS = 60, MAX_FEATURED = 6;

export type StoreCollection = { id: string; name: string; cover: string | null; items: string[] };
export type StoreLook = {
  v: 1; template: string; colors: StoreColors;
  background: { style: typeof BACKGROUND_STYLES[number]; from: string; to: string; angle: number; image: string | null };
  font: typeof FONTS[number]; buttons: typeof BUTTON_STYLES[number]; cards: typeof CARD_STYLES[number];
  logo: { shape: typeof LOGO_SHAPES[number]; size: typeof LOGO_SIZES[number]; placement: typeof PLACEMENTS[number] };
  banner: { height: number; focal: number };
  spacing: number; align: typeof ALIGNMENTS[number];
  sections: { key: StoreSectionKey; on: boolean }[];
  welcome: string; announcement: string; collections: StoreCollection[];
  wallpaper: PageWallpaper | null;
};
export type StoreIdentity = { bio: string; social: Record<string, string>; featured: string[]; logo: string | null; banner: string | null };
export type StoreDraft = { look: StoreLook; identity: StoreIdentity };

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list as readonly string[]).includes(v as string) ? v as T : fallback;
const num = (v: unknown, min: number, max: number, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const text = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max) : '';
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const hex = (v: unknown, fallback: string) => isHexColor(v) ? v.toLowerCase() : fallback;

/* ---------- colour arithmetic ---------- */
function rgb(color: string): [number, number, number] { const h = color.replace('#', ''); return [0, 2, 4].map(o => parseInt(h.slice(o, o + 2), 16)) as [number, number, number]; }
function luminance(color: string) {
  const [r, g, b] = rgb(color).map(c => { const s = c / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }) as [number, number, number];
  return .2126 * r + .7152 * g + .0722 * b;
}
export function contrastRatio(a: string, b: string) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
/** Black or white, whichever reads better on the given colour. */
export function readableOn(color: string) { return contrastRatio(color, '#ffffff') >= contrastRatio(color, '#111111') ? '#ffffff' : '#111111'; }
/** Keeps the member's colour when it is readable on the background, otherwise the nearest readable choice. */
export function ensureReadable(color: string, on: string, min = 4.5) { return contrastRatio(color, on) >= min ? color : readableOn(on); }
export function mix(a: string, b: string, amount: number) {
  const x = rgb(a), y = rgb(b);
  return '#' + x.map((c, i) => Math.round(c + ((y[i] ?? c) - c) * amount).toString(16).padStart(2, '0')).join('');
}

/* ---------- palettes and templates ---------- */
export type Palette = { id: string; label: string; colors: StoreColors; gradient?: [string, string] };
export const PALETTES: Palette[] = [
  { id: 'luxury', label: 'Luxury Black & Gold', colors: { primary: '#d4af37', secondary: '#1c1a17', accent: '#f1d77a', background: '#0b0b0c', text: '#f5f1e6', button: '#d4af37', border: '#3a3325' }, gradient: ['#0b0b0c', '#1f1a10'] },
  { id: 'minimal', label: 'Modern Minimalist', colors: { primary: '#111827', secondary: '#f3f4f6', accent: '#6b7280', background: '#fafafa', text: '#111827', button: '#111827', border: '#e5e7eb' }, gradient: ['#fafafa', '#eef0f3'] },
  { id: 'midnight', label: 'Midnight Blue', colors: { primary: '#60a5fa', secondary: '#16213e', accent: '#38bdf8', background: '#0b1220', text: '#e8eefc', button: '#3b82f6', border: '#24324f' }, gradient: ['#0b1220', '#14244a'] },
  { id: 'emerald', label: 'Emerald Luxury', colors: { primary: '#34d399', secondary: '#0f2a22', accent: '#d4af37', background: '#071a14', text: '#ecfdf5', button: '#10b981', border: '#1d4034' }, gradient: ['#071a14', '#0f3327'] },
  { id: 'white', label: 'Clean White', colors: { primary: '#0f766e', secondary: '#f1f5f9', accent: '#0ea5e9', background: '#ffffff', text: '#0f172a', button: '#0f766e', border: '#e2e8f0' }, gradient: ['#ffffff', '#f1f5f9'] },
  { id: 'royal', label: 'Royal Purple', colors: { primary: '#c4b5fd', secondary: '#241544', accent: '#f0abfc', background: '#140a2a', text: '#f3eefe', button: '#8b5cf6', border: '#3a2766' }, gradient: ['#140a2a', '#2b1259'] },
  { id: 'bold', label: 'Bold & Colorful', colors: { primary: '#f97316', secondary: '#1e1b4b', accent: '#22d3ee', background: '#111029', text: '#fdf4ff', button: '#ec4899', border: '#3b3577' }, gradient: ['#111029', '#3b0f52'] },
  { id: 'classic', label: 'PullBid Classic', colors: { primary: '#34d399', secondary: '#1e293b', accent: '#a78bfa', background: '#0f1722', text: '#f5f7fa', button: '#10b981', border: '#2a3646' }, gradient: ['#0f1722', '#182638'] },
];
const classic = PALETTES[PALETTES.length - 1]!;
const order = (first: StoreSectionKey[], off: StoreSectionKey[] = []) => [...first, ...STORE_SECTION_KEYS.filter(k => !first.includes(k))].map(key => ({ key, on: !off.includes(key) }));

export const DEFAULT_LOOK: StoreLook = {
  v: 1, template: 'classic', colors: { ...classic.colors },
  background: { style: 'plain', from: classic.gradient![0], to: classic.gradient![1], angle: 160, image: null },
  font: 'modern', buttons: 'rounded', cards: 'bordered', logo: { shape: 'rounded', size: 'medium', placement: 'left' },
  banner: { height: 260, focal: 50 }, spacing: 20, align: 'left',
  sections: order(['welcome', 'announcement', 'featured', 'collections', 'recent', 'popular', 'live', 'upcoming', 'reviews', 'about', 'social', 'sold']),
  welcome: '', announcement: '', collections: [], wallpaper: null,
};
export type StoreTemplate = { id: string; label: string; blurb: string; look: Omit<StoreLook, 'welcome' | 'announcement' | 'collections' | 'v'> };
const template = (id: string, label: string, blurb: string, palette: string, rest: Partial<StoreLook>): StoreTemplate => {
  const p = PALETTES.find(x => x.id === palette) ?? classic;
  const { welcome: _w, announcement: _a, collections: _c, v: _v, ...base } = DEFAULT_LOOK;
  return { id, label, blurb, look: { ...base, colors: { ...p.colors }, background: { ...base.background, from: p.gradient?.[0] ?? p.colors.background, to: p.gradient?.[1] ?? p.colors.secondary }, ...rest, template: id } };
};
export const TEMPLATES: StoreTemplate[] = [
  template('classic', 'PullBid Classic', 'The standard storefront, ready to adjust.', 'classic', {}),
  template('boutique', 'Signature Boutique', 'Black and gold, serif headings, a tall banner and featured pieces first.', 'luxury', { font: 'editorial', buttons: 'square', cards: 'elevated', logo: { shape: 'circle', size: 'large', placement: 'center' }, align: 'center', banner: { height: 340, focal: 50 }, spacing: 28, background: { style: 'gradient', from: '#0b0b0c', to: '#1f1a10', angle: 160, image: null }, sections: order(['welcome', 'featured', 'collections', 'announcement', 'recent', 'reviews', 'about', 'social']) }),
  template('catalog', 'Clean Catalog', 'Bright, simple and product-first.', 'white', { font: 'modern', buttons: 'rounded', cards: 'minimal', logo: { shape: 'square', size: 'small', placement: 'left' }, banner: { height: 180, focal: 50 }, spacing: 16, sections: order(['announcement', 'recent', 'collections', 'featured', 'popular', 'reviews', 'about', 'social'], ['welcome']) }),
  template('live', 'Live Seller', 'Built around your shows: live now and upcoming shows lead.', 'midnight', { font: 'rounded', buttons: 'pill', cards: 'glass', logo: { shape: 'circle', size: 'medium', placement: 'left' }, banner: { height: 240, focal: 50 }, background: { style: 'gradient', from: '#0b1220', to: '#14244a', angle: 135, image: null }, sections: order(['announcement', 'live', 'upcoming', 'featured', 'recent', 'reviews', 'welcome', 'about', 'social']) }),
  template('gallery', "Collector's Gallery", 'Deep green with gold accents; collections and featured items on show.', 'emerald', { font: 'classic', buttons: 'outline', cards: 'bordered', logo: { shape: 'rounded', size: 'large', placement: 'left' }, banner: { height: 300, focal: 50 }, spacing: 24, sections: order(['welcome', 'collections', 'featured', 'popular', 'recent', 'reviews', 'about', 'social', 'announcement']) }),
  template('market', 'Bold Market', 'Bright colours and rounded buttons for a lively shop.', 'bold', { font: 'rounded', buttons: 'pill', cards: 'elevated', logo: { shape: 'rounded', size: 'medium', placement: 'center' }, align: 'center', banner: { height: 220, focal: 50 }, background: { style: 'gradient', from: '#111029', to: '#3b0f52', angle: 120, image: null }, sections: order(['announcement', 'featured', 'popular', 'recent', 'collections', 'live', 'reviews', 'about', 'social']) }),
  template('royal', 'Royal Showcase', 'Purple tones with a centred identity.', 'royal', { font: 'editorial', buttons: 'rounded', cards: 'glass', logo: { shape: 'circle', size: 'large', placement: 'center' }, align: 'center', banner: { height: 280, focal: 50 }, background: { style: 'gradient', from: '#140a2a', to: '#2b1259', angle: 150, image: null }, sections: order(['welcome', 'featured', 'collections', 'recent', 'reviews', 'about', 'social']) }),
];
/** A template changes the design only: words, collections and every store record stay as they are. */
export function applyTemplate(look: StoreLook, id: string): StoreLook {
  const t = TEMPLATES.find(x => x.id === id);
  if (!t) return look;
  return { ...look, ...structuredCloneSafe(t.look), background: { ...t.look.background, image: look.background.image }, wallpaper: look.wallpaper, v: 1 };
}
export function applyPalette(look: StoreLook, id: string): StoreLook {
  const p = PALETTES.find(x => x.id === id);
  if (!p) return look;
  return { ...look, colors: { ...p.colors }, background: { ...look.background, from: p.gradient?.[0] ?? p.colors.background, to: p.gradient?.[1] ?? p.colors.secondary } };
}
function structuredCloneSafe<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

/* ---------- reading stored values safely ---------- */
/** True for an image this store's owner uploaded to their own folder; nothing else may be shown. */
export function ownedImage(value: unknown, prefix: string | null | undefined): string | null {
  if (typeof value !== 'string' || !prefix || !value.startsWith(prefix)) return null;
  return /^[a-z-]+[0-9a-f-]+\.jpg$/i.test(value.slice(prefix.length)) ? value : null;
}
export function normalizeSections(raw: unknown): StoreLook['sections'] {
  const seen = new Set<string>(); const out: StoreLook['sections'] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = obj(item); const key = r['key'];
    if (typeof key !== 'string' || !(STORE_SECTION_KEYS as readonly string[]).includes(key) || seen.has(key)) continue;
    seen.add(key); out.push({ key: key as StoreSectionKey, on: r['on'] !== false });
  }
  for (const s of DEFAULT_LOOK.sections) if (!seen.has(s.key)) out.push({ ...s });
  return out;
}
export function normalizeCollections(raw: unknown): StoreCollection[] {
  const ids = new Set<string>(); const out: StoreCollection[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = obj(item); const id = typeof r['id'] === 'string' && /^[a-z0-9-]{1,40}$/i.test(r['id']) ? r['id'] : ''; const name = text(r['name'], 40);
    if (!id || !name || ids.has(id) || out.length >= MAX_COLLECTIONS) continue;
    const items = [...new Set((Array.isArray(r['items']) ? r['items'] : []).filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, MAX_COLLECTION_ITEMS);
    ids.add(id); out.push({ id, name, items, cover: typeof r['cover'] === 'string' && items.includes(r['cover']) ? r['cover'] : null });
  }
  return out;
}
/** A complete, safe look from anything stored; null when nothing was saved (the standard storefront). */
export function normalizeLook(raw: unknown, imagePrefix?: string | null): StoreLook | null {
  const r = obj(raw);
  if (!Object.keys(r).length) return null;
  const d = DEFAULT_LOOK, c = obj(r['colors']), b = obj(r['background']), l = obj(r['logo']), bn = obj(r['banner']);
  const colors = Object.fromEntries(COLOR_KEYS.map(k => [k, hex(c[k], d.colors[k])])) as StoreColors;
  const image = ownedImage(b['image'], imagePrefix);
  const style = pick(b['style'], BACKGROUND_STYLES, 'plain');
  return {
    v: 1, template: text(r['template'], 24) || 'custom', colors,
    background: { style: style === 'image' && !image ? 'plain' : style, from: hex(b['from'], colors.background), to: hex(b['to'], colors.secondary), angle: num(b['angle'], 0, 360, 160), image },
    font: pick(r['font'], FONTS, d.font), buttons: pick(r['buttons'], BUTTON_STYLES, d.buttons), cards: pick(r['cards'], CARD_STYLES, d.cards),
    logo: { shape: pick(l['shape'], LOGO_SHAPES, d.logo.shape), size: pick(l['size'], LOGO_SIZES, d.logo.size), placement: pick(l['placement'], PLACEMENTS, d.logo.placement) },
    banner: { height: num(bn['height'], 140, 420, d.banner.height), focal: num(bn['focal'], 0, 100, 50) },
    spacing: num(r['spacing'], 12, 32, d.spacing), align: pick(r['align'], ALIGNMENTS, d.align),
    sections: normalizeSections(r['sections']), welcome: text(r['welcome'], 240), announcement: text(r['announcement'], 200),
    collections: normalizeCollections(r['collections']),
    wallpaper: normalizePageWallpaper(r['wallpaper'], imagePrefix),
  };
}
export function normalizeIdentity(raw: unknown, imagePrefix?: string | null): StoreIdentity {
  const r = obj(raw), s = obj(r['social']);
  const social: Record<string, string> = {};
  for (const p of SOCIAL_PLATFORMS) { const v = text(s[p], 300); if (v) social[p] = v; }
  return {
    bio: text(r['bio'], 280), social,
    featured: [...new Set((Array.isArray(r['featured']) ? r['featured'] : []).filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, MAX_FEATURED),
    logo: ownedImage(r['logo'], imagePrefix), banner: ownedImage(r['banner'], imagePrefix),
  };
}
export function normalizeDraft(raw: unknown, imagePrefix?: string | null): StoreDraft | null {
  const r = obj(raw); const look = normalizeLook(r['look'], imagePrefix);
  return look ? { look, identity: normalizeIdentity(r['identity'], imagePrefix) } : null;
}

/* ---------- editing helpers ---------- */
export function moveSection(sections: StoreLook['sections'], from: number, to: number): StoreLook['sections'] {
  if (from === to || from < 0 || to < 0 || from >= sections.length || to >= sections.length) return sections;
  const next = [...sections]; const [item] = next.splice(from, 1); if (!item) return sections; next.splice(to, 0, item); return next;
}
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list]; const [item] = next.splice(from, 1); if (item === undefined) return list; next.splice(to, 0, item); return next;
}
/** Removes listings that are no longer on sale from featured picks and collections, never the listings themselves. */
export function keepEligible(draft: StoreDraft, eligible: string[]): StoreDraft {
  const ok = new Set(eligible);
  return { identity: { ...draft.identity, featured: draft.identity.featured.filter(id => ok.has(id)) },
    look: { ...draft.look, collections: draft.look.collections.map(c => { const items = c.items.filter(id => ok.has(id)); return { ...c, items, cover: c.cover && items.includes(c.cover) ? c.cover : null }; }) } };
}
export function sameDraft(a: StoreDraft | null, b: StoreDraft | null) { return JSON.stringify(a) === JSON.stringify(b); }

/* ---------- what the storefront renders ---------- */
export type ReadabilityNote = { key: ColorKey; from: string; to: string };
/** Colours as they will actually be shown: unreadable text is replaced, so a store can never publish hidden text. */
export function shownColors(look: StoreLook): { colors: StoreColors; notes: ReadabilityNote[] } {
  const c = look.colors; const notes: ReadabilityNote[] = [];
  const fix = (key: ColorKey, min: number) => { const to = ensureReadable(c[key], c.background, min); if (to !== c[key]) notes.push({ key, from: c[key], to }); return to; };
  return { colors: { ...c, text: fix('text', 4.5), primary: fix('primary', 3) }, notes };
}
/** Scoped design tokens for the storefront container only; the rest of PullBid Live keeps its own look. */
export function lookStyle(look: StoreLook): Record<string, string> {
  const { colors: c } = shownColors(look); const bg = c.background;
  const surface = mix(bg, c.text, .06);
  const backgroundImage = look.wallpaper?.enabled ? 'none' : look.background.style === 'gradient' ? `linear-gradient(${look.background.angle}deg, ${look.background.from}, ${look.background.to})`
    : look.background.style === 'image' && look.background.image ? `linear-gradient(${bg}d9, ${bg}d9), url("${look.background.image}")` : 'none';
  return {
    '--background': bg, '--foreground': c.text, '--card': surface, '--card-foreground': c.text, '--popover': surface, '--popover-foreground': c.text,
    '--muted': mix(bg, c.text, .1), '--muted-foreground': ensureReadable(mix(c.text, bg, .35), bg), '--primary': c.primary, '--primary-foreground': readableOn(c.primary),
    '--secondary': c.secondary, '--secondary-foreground': readableOn(c.secondary), '--accent': mix(bg, c.accent, .22), '--accent-foreground': c.text,
    '--highlight': c.accent, '--border': c.border, '--input': c.border, '--ring': c.primary,
    '--store-button': c.button, '--store-button-fg': readableOn(c.button), '--store-gap': `${look.spacing}px`, '--store-banner-h': `${look.banner.height}px`,
    '--wallpaper-card-opacity': `${look.wallpaper?.cardOpacity ?? 100}%`, '--wallpaper-accent': look.wallpaper?.accent ?? c.primary,
    backgroundColor: bg, backgroundImage, backgroundSize: 'cover', backgroundPosition: 'center', color: c.text,
  };
}
export const LOGO_PX: Record<StoreLook['logo']['size'], number> = { small: 64, medium: 96, large: 128 };
export const logoRadius = (shape: StoreLook['logo']['shape']) => shape === 'circle' ? '9999px' : shape === 'square' ? '4px' : '18px';
export const visibleSections = (look: StoreLook) => look.sections.filter(s => s.on).map(s => s.key);
