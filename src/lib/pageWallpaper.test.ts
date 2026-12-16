import { describe, expect, it } from 'vitest';
import { normalizePageWallpaper, WALLPAPER_GALLERY } from './pageWallpaper';
import { storageRef } from './storageMedia';

const prefix = 'https://backend.example/storage/v1/object/public/personal-profile-media/owner/';
const gallery = { enabled: true, source: { kind: 'gallery', id: WALLPAPER_GALLERY[0].id } };

describe('page wallpaper validation', () => {
  it('recognizes personal-media references only on the configured backend origin', () => {
    const origin = 'https://testing.example';
    expect(storageRef(`${origin}/storage/v1/object/public/personal-profile-media/u1/wallpaper.jpg`, origin)).toEqual({ bucket: 'personal-profile-media', path: 'u1/wallpaper.jpg' });
    expect(storageRef('https://other.example/storage/v1/object/public/personal-profile-media/u1/wallpaper.jpg', origin)).toBeNull();
  });
  it('accepts only built-in gallery identifiers', () => {
    expect(normalizePageWallpaper(gallery)?.source).toEqual(gallery.source);
    expect(normalizePageWallpaper({ ...gallery, source: { kind: 'gallery', id: '../../private' } })).toBeNull();
  });
  it('accepts only an uploaded jpg in the current owner folder', () => {
    expect(normalizePageWallpaper({ ...gallery, source: { kind: 'upload', url: `${prefix}wallpaper-123e4567-e89b-42d3-a456-426614174000.jpg` } }, prefix)?.source.kind).toBe('upload');
    expect(normalizePageWallpaper({ ...gallery, source: { kind: 'upload', url: `${prefix.replace('owner', 'other')}wallpaper-123e4567-e89b-42d3-a456-426614174000.jpg` } }, prefix)).toBeNull();
    expect(normalizePageWallpaper({ ...gallery, source: { kind: 'upload', url: `${prefix}wallpaper-123e4567-e89b-42d3-a456-426614174000.svg` } }, prefix)).toBeNull();
  });
  it('bounds visual controls and never accepts arbitrary CSS', () => {
    const result = normalizePageWallpaper({ ...gallery, zoom: 999, dimming: -5, blur: 900, fit: 'url(javascript:alert(1))', attachment: 'fixed', accent: 'red;position:fixed' })!;
    expect(result.zoom).toBe(250); expect(result.dimming).toBe(0); expect(result.blur).toBe(16); expect(result.fit).toBe('cover'); expect(result.accent).toBe('#d4af37');
  });
  it('supports removing a wallpaper with a null design', () => {
    expect(normalizePageWallpaper(null)).toBeNull();
    expect(normalizePageWallpaper({})).toBeNull();
  });
});
