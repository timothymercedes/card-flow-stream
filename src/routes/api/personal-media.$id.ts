import { createFileRoute } from '@tanstack/react-router';

// Direct media: every request re-checks the caller, the media slot and the
// parent story audience before streaming bytes. No public or signed URLs.
export const Route = createFileRoute('/api/personal-media/$id')({
  server: { handlers: { GET: async ({ request, params }) => {
    const s = await import('@/lib/personalProfileVisitor.server');
    try { s.assertIsolatedPersonalProfile(request); } catch { return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, no-store', 'CDN-Cache-Control': 'no-store' } }); }
    const db = await s.admin();
    const viewer=await s.optionalViewer(db, request);
    // Only a Staff Portal request names a recorded staff access; without it staff are ordinary members here.
    const staffAccess = s.staffAccessFromRequest(request);
    const item = await s.authorizeMedia(db, viewer, params.id, staffAccess);
    if (!item) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    // ?poster=1 returns a Reel's stored preview picture under exactly the same permission check as its video.
    if (new URL(request.url).searchParams.get('poster') === '1') {
      const { reelPosterPath } = await import('@/lib/reelCreator');
      const path = item.kind === 'video' ? reelPosterPath(item.object_path) : null;
      const picture = path ? await db.storage.from('personal-profile-media').download(path) : null;
      if (!picture || picture.error || !picture.data) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      const fresh=await s.authorizeMedia(db,await s.optionalViewer(db,request),params.id,staffAccess);
      if(!fresh||fresh.object_path!==item.object_path)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
      return new Response(picture.data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    }
    const file = await db.storage.from('personal-profile-media').download(item.object_path);
    if (file.error || !file.data) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    const fresh=await s.authorizeMedia(db,await s.optionalViewer(db,request),params.id,staffAccess);
    if(!fresh||fresh.object_path!==item.object_path)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
    return new Response(file.data, { headers: { 'Content-Type': file.data.type || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  } } },
});
