import { createClient } from '@supabase/supabase-js';
import { normalizePageWallpaper, wallpaperUploadPrefix } from './pageWallpaper';
import { storageRef } from './storageMedia';

const HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', 'CDN-Cache-Control': 'no-store', 'Vary': 'Authorization', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
const denied = () => new Response('Wallpaper unavailable.', { status: 404, headers: HEADERS });
const UUID = /^[0-9a-f-]{36}$/i;

/** Exact-record wallpaper delivery. A caller cannot choose an arbitrary bucket path. */
export async function servePageWallpaper(request: Request) {
  try {
    const origin = process.env['SUPABASE_URL'], key = process.env['SUPABASE_PUBLISHABLE_KEY'];
    if (!origin || !key) return denied();
    const params = new URL(request.url).searchParams;
    const owner = params.get('owner') ?? '', scope = params.get('scope') ?? '', draft = params.get('draft') === '1';
    if (!UUID.test(owner) || (scope !== 'personal' && scope !== 'store')) return denied();
    const authorization = request.headers.get('authorization');
    const caller = createClient(origin, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers); headers.set('apikey', key);
      if (authorization) headers.set('Authorization', authorization); else if (key.startsWith('sb_')) headers.delete('Authorization');
      return fetch(input, { ...init, headers });
    } } });
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const admin = supabaseAdmin as any;
    let viewer: string | null = null;
    if (authorization?.startsWith('Bearer ')) {
      const result = await caller.auth.getUser(authorization.slice(7));
      if (result.error || !result.data.user) return denied();
      viewer = result.data.user.id;
    }
    let wallpaper: ReturnType<typeof normalizePageWallpaper> = null;
    let bucket = '';
    if (scope === 'store') {
      bucket = 'listing-images';
      const prefix = wallpaperUploadPrefix(origin, bucket, owner);
      if (draft) {
        if (viewer !== owner) return denied();
        const mine = await caller.rpc('store_appearance_mine');
        if (mine.error) return denied();
        const { normalizeDraft } = await import('./storeAppearance');
        wallpaper = normalizeDraft((mine.data as Record<string, unknown> | null)?.['draft'], prefix)?.look.wallpaper ?? null;
      } else {
        const published = await admin.rpc('store_appearance_public', { _seller: owner });
        if (published.error) return denied();
        const { normalizeLook } = await import('./storeAppearance');
        wallpaper = normalizeLook(published.data, prefix)?.wallpaper ?? null;
      }
    } else {
      bucket = 'personal-profile-media';
      const prefix = wallpaperUploadPrefix(origin, bucket, owner);
      if (draft) {
        // The studio preview of an unpublished background: the owner only, read with the owner's own access.
        if (viewer !== owner) return denied();
        const mine = await caller.from('personal_appearance').select('draft').eq('user_id', owner).maybeSingle();
        if (mine.error) return denied();
        const { normalizePersonalDesign } = await import('./personalAppearance');
        wallpaper = normalizePersonalDesign(mine.data?.draft, prefix)?.wallpaper ?? null;
      } else {
        const row = await admin.from('personal_wallpapers').select('design').eq('user_id', owner).maybeSingle();
        if (row.error || !row.data) return denied();
        wallpaper = normalizePageWallpaper(row.data.design, prefix);
      }
      if (viewer !== owner) {
        const visitor = await import('./personalProfileVisitor.server');
        visitor.assertIsolatedPersonalProfile(request);
        const identity = await admin.from('personal_social_identities').select('audience').eq('user_id', owner).maybeSingle();
        if (identity.error || !identity.data) return denied();
        const tier = await visitor.relationship(admin, viewer, owner);
        const { canSeeIdentity } = await import('./personalProfileAudience');
        if (tier === 'blocked' || !canSeeIdentity(tier, identity.data.audience)) return denied();
      }
    }
    if (!wallpaper?.enabled || wallpaper.source.kind !== 'upload') return denied();
    const ref = storageRef(wallpaper.source.url, origin);
    if (!ref || ref.bucket !== bucket || !ref.path.startsWith(`${owner}/`)) return denied();
    const file = await admin.storage.from(bucket).download(ref.path);
    if (file.error || !file.data || file.data.size > 12 * 1024 * 1024) return denied();
    const mime = file.data.type;
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return denied();
    return new Response(file.data, { status: 200, headers: { ...HEADERS, 'Content-Type': mime, 'Content-Length': String(file.data.size) } });
  } catch { return denied(); }
}
