import { WALLPAPER_ASSETS } from './wallpaperAssets';

export const WALLPAPER_FITS = ['cover', 'contain', 'repeat'] as const;
export const WALLPAPER_ATTACHMENTS = ['scroll', 'fixed'] as const;
export const WALLPAPER_GALLERY = [
  { id: 'black-marble-gold', label: 'Black marble & gold', description: 'Luxury black marble with warm gold veins.' },
  { id: 'sunset-skyline', label: 'Sunset skyline', description: 'A vivid purple and pink city sunset.' },
  { id: 'galaxy', label: 'Galaxy', description: 'Deep space, stars and a luminous night sky.' },
  { id: 'tropical-beach', label: 'Tropical beach', description: 'Turquoise water and a quiet island shore.' },
  { id: 'rose-luxury', label: 'Rose luxury', description: 'Soft roses with an elegant editorial feel.' },
  { id: 'neon-nights', label: 'Neon nights', description: 'City lights and electric night colour.' },
  { id: 'golden-dunes', label: 'Golden dunes', description: 'Warm sculptural sand and soft evening light.' },
] as const;

export type WallpaperGalleryId = typeof WALLPAPER_GALLERY[number]['id'];
export type PageWallpaper = {
  enabled: boolean;
  source: { kind: 'gallery'; id: WallpaperGalleryId } | { kind: 'upload'; url: string };
  zoom: number;
  x: number;
  y: number;
  brightness: number;
  dimming: number;
  opacity: number;
  blur: number;
  cardOpacity: number;
  fit: typeof WALLPAPER_FITS[number];
  attachment: typeof WALLPAPER_ATTACHMENTS[number];
  accent: string;
};

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown, min: number, max: number, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
const pick = <T extends string>(value: unknown, values: readonly T[], fallback: T): T => values.includes(value as T) ? value as T : fallback;
const galleryIds = WALLPAPER_GALLERY.map(item => item.id);
const HEX = /^#[0-9a-f]{6}$/i;

export function wallpaperGalleryUrl(id: WallpaperGalleryId) { return WALLPAPER_ASSETS[id]!; }
export function wallpaperUploadPrefix(origin: string, bucket: string, ownerId: string) {
  return `${origin.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${ownerId}/`;
}

/** Only known bundled gallery images or a current owner's own uploaded JPG may become a wallpaper. */
export function normalizePageWallpaper(raw: unknown, uploadPrefix?: string | null): PageWallpaper | null {
  const value = object(raw);
  if (!Object.keys(value).length) return null;
  const source = object(value['source']);
  let normalizedSource: PageWallpaper['source'] | null = null;
  if (source['kind'] === 'gallery' && galleryIds.includes(source['id'] as WallpaperGalleryId)) normalizedSource = { kind: 'gallery', id: source['id'] as WallpaperGalleryId };
  if (source['kind'] === 'upload' && typeof source['url'] === 'string' && uploadPrefix && source['url'].startsWith(uploadPrefix) && /^[a-z-]+[0-9a-f-]+\.jpg$/i.test(source['url'].slice(uploadPrefix.length))) normalizedSource = { kind: 'upload', url: source['url'] };
  if (!normalizedSource) return null;
  return {
    enabled: value['enabled'] !== false,
    source: normalizedSource,
    zoom: number(value['zoom'], 100, 250, 100),
    x: number(value['x'], 0, 100, 50),
    y: number(value['y'], 0, 100, 50),
    brightness: number(value['brightness'], 30, 140, 100),
    dimming: number(value['dimming'], 0, 85, 38),
    opacity: number(value['opacity'], 20, 100, 100),
    blur: number(value['blur'], 0, 16, 0),
    cardOpacity: number(value['cardOpacity'], 35, 100, 82),
    fit: pick(value['fit'], WALLPAPER_FITS, 'cover'),
    attachment: pick(value['attachment'], WALLPAPER_ATTACHMENTS, 'scroll'),
    accent: typeof value['accent'] === 'string' && HEX.test(value['accent']) ? value['accent'].toLowerCase() : '#d4af37',
  };
}

export function wallpaperCss(design: PageWallpaper) {
  return {
    '--wallpaper-card-opacity': `${design.cardOpacity}%`,
    '--wallpaper-accent': design.accent,
  } as Record<string, string>;
}
