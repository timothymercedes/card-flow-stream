// Personal Profile design: every control in the Design Studio is one field here, checked again on the server
// before it is saved and before it is shown, so the studio preview, the owner's page and the visitor's page use
// the same values. A profile with nothing published renders exactly as before (look = null).
import type { CSSProperties } from 'react';
import { normalizePageWallpaper, type PageWallpaper } from './pageWallpaper';

export const LOOK_COVERS = ['auto', 'image', 'collage', 'plain', 'gradient'] as const;
export const LOOK_TONES = ['charcoal', 'mint', 'paper'] as const;
export const LOOK_SHAPES = ['circle', 'portrait', 'square'] as const;
export const LOOK_SIZES = ['small', 'medium', 'large'] as const;
export const LOOK_POSITIONS = ['left', 'center', 'right'] as const;
export const LOOK_LAYOUTS = ['classic', 'centered', 'compact'] as const;
export type PersonalLook = {
  v: 1;
  cover: typeof LOOK_COVERS[number];
  coverHeight: number; overlap: number; overlay: number;
  tone: typeof LOOK_TONES[number];
  avatarShape: typeof LOOK_SHAPES[number];
  avatarSize: typeof LOOK_SIZES[number];
  avatarPosition: typeof LOOK_POSITIONS[number];
};
export type PersonalLayout = typeof LOOK_LAYOUTS[number];
/** What the page looked like before any design was published; the studio starts from these values. */
export const DEFAULT_PERSONAL_LOOK: PersonalLook = { v: 1, cover: 'auto', coverHeight: 260, overlap: 68, overlay: 0, tone: 'charcoal', avatarShape: 'circle', avatarSize: 'medium', avatarPosition: 'left' };
export const LOOK_AVATAR_PX: Record<PersonalLook['avatarSize'], number> = { small: 96, medium: 136, large: 168 };

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback);
const bound = (value: unknown, min: number, max: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback);

/** Null when nothing usable is saved; otherwise every field is present and inside its allowed range. */
export function normalizePersonalLook(value: unknown): PersonalLook | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, d = DEFAULT_PERSONAL_LOOK;
  return {
    v: 1,
    cover: pick(v['cover'], LOOK_COVERS, d.cover),
    coverHeight: bound(v['coverHeight'], 160, 420, d.coverHeight),
    overlap: bound(v['overlap'], 0, 80, d.overlap),
    overlay: bound(v['overlay'], 0, 70, d.overlay),
    tone: pick(v['tone'], LOOK_TONES, d.tone),
    avatarShape: pick(v['avatarShape'], LOOK_SHAPES, d.avatarShape),
    avatarSize: pick(v['avatarSize'], LOOK_SIZES, d.avatarSize),
    avatarPosition: pick(v['avatarPosition'], LOOK_POSITIONS, d.avatarPosition),
  };
}

export type PersonalDesign = { look: PersonalLook; layout: PersonalLayout; focal: number; wallpaper: PageWallpaper | null };
/** The whole design the studio saves (as a draft or published); the wallpaper must be the owner's own upload or a gallery preset. */
export function normalizePersonalDesign(value: unknown, wallpaperPrefix: string): PersonalDesign | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const look = normalizePersonalLook(v['look']);
  if (!look) return null;
  return { look, layout: pick(v['layout'], LOOK_LAYOUTS, 'classic'), focal: bound(v['focal'], 0, 100, 50), wallpaper: v['wallpaper'] ? normalizePageWallpaper(v['wallpaper'], wallpaperPrefix) : null };
}

/** The attributes and CSS variables the profile page reads (see "Personal look" in src/styles.css). */
export function personalLookProps(look: PersonalLook | null): { attrs: Record<string, string>; style: CSSProperties } {
  if (!look) return { attrs: {}, style: {} };
  return {
    attrs: { 'data-look': '1', 'data-look-cover': look.cover, 'data-look-tone': look.tone, 'data-look-shape': look.avatarShape, 'data-look-position': look.avatarPosition },
    style: {
      ['--look-cover-h' as string]: `${look.coverHeight}px`,
      ['--look-overlap' as string]: `${look.overlap}px`,
      ['--look-overlay' as string]: String(look.overlay / 100),
      ['--look-avatar' as string]: `${LOOK_AVATAR_PX[look.avatarSize]}px`,
    },
  };
}
