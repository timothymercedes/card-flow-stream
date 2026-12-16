import { describe, expect, it } from 'vitest';
import { DEFAULT_PERSONAL_LOOK, normalizePersonalDesign, normalizePersonalLook, personalLookProps } from './personalAppearance';

const PREFIX = 'https://x.supabase.co/storage/v1/object/public/personal-profile-media/11111111-1111-1111-1111-111111111111/';

describe('Personal Profile design is saved and shown from one checked record', () => {
  it('shows a profile with nothing published exactly as before', () => {
    expect(normalizePersonalLook(null)).toBeNull();
    expect(personalLookProps(null)).toEqual({ attrs: {}, style: {} });
  });
  it('keeps every studio control: cover style, height, overlay, tone, picture shape, size, position and overlap', () => {
    const saved = { v: 1, cover: 'gradient', coverHeight: 380, overlap: 40, overlay: 35, tone: 'mint', avatarShape: 'square', avatarSize: 'large', avatarPosition: 'right' };
    expect(normalizePersonalLook(saved)).toEqual(saved);
    const props = personalLookProps(normalizePersonalLook(saved));
    expect(props.attrs).toEqual({ 'data-look': '1', 'data-look-cover': 'gradient', 'data-look-tone': 'mint', 'data-look-shape': 'square', 'data-look-position': 'right' });
    expect(props.style).toMatchObject({ '--look-cover-h': '380px', '--look-overlap': '40px', '--look-overlay': '0.35', '--look-avatar': '168px' });
  });
  it('never trusts a stored value: unknown choices fall back and numbers stay in range', () => {
    expect(normalizePersonalLook({ cover: 'url(evil)', coverHeight: 99999, overlap: -5, overlay: 'x', tone: 'red', avatarShape: 'star', avatarSize: 'huge', avatarPosition: 'top' }))
      .toEqual({ ...DEFAULT_PERSONAL_LOOK, coverHeight: 420, overlap: 0 });
  });
  it('saves layout, focal position and wallpaper with the look, and refuses a wallpaper from someone else\'s folder', () => {
    const design = normalizePersonalDesign({ look: {}, layout: 'centered', focal: 30, wallpaper: { enabled: true, source: { kind: 'gallery', id: 'black-marble-gold' } } }, PREFIX);
    expect(design?.layout).toBe('centered');
    expect(design?.focal).toBe(30);
    expect(design?.wallpaper?.source).toEqual({ kind: 'gallery', id: 'black-marble-gold' });
    const foreign = normalizePersonalDesign({ look: {}, wallpaper: { enabled: true, source: { kind: 'upload', url: 'https://x.supabase.co/storage/v1/object/public/personal-profile-media/22222222-2222-2222-2222-222222222222/wallpaper-33333333-3333-3333-3333-333333333333.jpg' } } }, PREFIX);
    expect(foreign?.wallpaper).toBeNull();
    expect(normalizePersonalDesign('nope', PREFIX)).toBeNull();
  });
});
