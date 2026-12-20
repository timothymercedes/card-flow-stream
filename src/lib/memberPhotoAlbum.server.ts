import { publicActivityRows } from './publicActivityPosts.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { ACCOUNT_PICTURES, ALBUM_BUCKET, PRIVATE_PICTURE_BUCKET, PUBLIC_PICTURE_BUCKETS, STORE_PICTURE_BUCKET, albumChanges, albumDeleteCheck, historyPictureViewable, ownedPicturePath, sealedOrigin, sealedPath, storeIsPublic, type AlbumKind, type AlbumPicture } from './memberPhotoAlbum';
import { historyPublicUrl } from './memberMediaShare';

type Admin = SupabaseClient<Database>;
const base = () => process.env['SUPABASE_URL'] ?? '';

/**
 * Earlier pictures a visitor may see: replaced profile pictures, cover photos, store logos and banners the member has
 * not hidden or deleted. Store pictures appear only while the store is public. Each picture is authorized again by the
 * media route when it is opened (historyPictureAllowed).
 */
export async function publicPictureAlbum(db: Admin, userId: string): Promise<AlbumPicture[]> {
  const [rows, seller, made] = await Promise.all([
    db.from('member_media_history').select('id,kind,bucket,object_path,uploaded_at').eq('user_id', userId).eq('visibility', 'public').eq('is_current', false).in('kind', ['profile_picture', 'cover_photo', 'store_logo', 'store_banner']).order('uploaded_at', { ascending: false, nullsFirst: false }).order('id').limit(120),
    db.from('profiles').select('is_seller,seller_status').eq('id', userId).maybeSingle(),
    // Each picture's own Community post, read together with the pictures.
    db.from('posts').select('id,activity_source_id,activity_kind').eq('user_id', userId).in('activity_kind', ['profile_picture', 'cover_photo', 'store_logo', 'store_banner']).is('deleted_at', null).limit(300),
  ]);
  if (rows.error) return [];
  const visiblePosts = await publicActivityRows(made.error ? [] : made.data ?? []);
  const postOf = new Map(visiblePosts.map((p) => [p.activity_source_id, p.id]));
  const store = !seller.error && storeIsPublic(seller.data);
  const out: AlbumPicture[] = [];
  for (const r of rows.data ?? []) {
    const kind = r.kind as AlbumKind;
    if (kind === 'profile_picture' && r.bucket === ALBUM_BUCKET) out.push({ id: r.id, url: historyPublicUrl(base(), r.bucket, r.object_path), uploaded_at: r.uploaded_at, kind });
    else if ((kind === 'store_logo' || kind === 'store_banner') && r.bucket === STORE_PICTURE_BUCKET) { if (store) out.push({ id: r.id, url: historyPublicUrl(base(), r.bucket, r.object_path), uploaded_at: r.uploaded_at, kind }); }
    // An earlier cover photo is in private storage: its address is only a reference, checked again when the picture is opened.
    else if (kind === 'cover_photo' && r.bucket === PRIVATE_PICTURE_BUCKET && r.object_path.startsWith(`${userId}/`)) out.push({ id: r.id, url: historyPublicUrl(base(), r.bucket, r.object_path), uploaded_at: r.uploaded_at, kind });
  }
  return out.map((p) => ({ ...p, post_id: postOf.get(p.id) ?? null }));
}

/** The Community post of the profile picture in use now, or null (one read). */
export async function currentPicturePost(db: Admin, userId: string): Promise<string | null> {
  const [row, posts] = await Promise.all([
    db.from('member_media_history').select('id').eq('user_id', userId).eq('kind', 'profile_picture').eq('bucket', ALBUM_BUCKET).eq('is_current', true).eq('visibility', 'public').limit(1).maybeSingle(),
    db.from('posts').select('id,activity_source_id,activity_kind').eq('user_id', userId).eq('activity_kind', 'profile_picture').is('deleted_at', null).order('created_at', { ascending: false }).limit(20),
  ]);
  const current = row.error ? null : row.data?.id ?? null;
  if (!current || posts.error) return null;
  return (await publicActivityRows(posts.data ?? [])).find((p) => p.activity_source_id === current)?.id ?? null;
}

/**
 * A new cover photo is recorded as the cover in use, so it is announced in Community like the other pictures (as a
 * sentence only: cover files stay in private storage). Visitors are still served the cover in use by the profile
 * itself; this record becomes an earlier picture when the cover is replaced.
 */
export async function recordNewCover(db: Admin, userId: string, objectPath: string) {
  if (!objectPath.startsWith(`${userId}/`) || objectPath.includes('..')) return false;
  // Only a cover that is really stored is recorded, with the date the file itself was stored.
  const name = objectPath.slice(userId.length + 1);
  const found = await db.storage.from(PRIVATE_PICTURE_BUCKET).list(userId, { search: name, limit: 5 });
  const file = found.error ? null : (found.data ?? []).find((f) => f.name === name);
  if (!file?.created_at) return false;
  const { error } = await db.from('member_media_history').upsert({ user_id: userId, kind: 'cover_photo', bucket: PRIVATE_PICTURE_BUCKET, object_path: objectPath, uploaded_at: file.created_at, is_current: true, visibility: 'public', source: 'upload' }, { onConflict: 'bucket,object_path', ignoreDuplicates: true });
  return !error;
}

/**
 * Makes the history agree with the member's profile picture, store logo and store banner in use now: a replaced one
 * stays in Photos, a new one is added. userId must come from the verified session.
 */
export async function syncCurrentPicture(db: Admin, userId: string) {
  const profile = await db.from('profiles').select('avatar_url,store_logo_url,banner_url').eq('id', userId).maybeSingle();
  if (profile.error) throw new Error('Your picture could not be checked.');
  let added = false, changed = 0;
  for (const p of ACCOUNT_PICTURES) {
    const url = (profile.data?.[p.column] ?? null) as string | null;
    const path = ownedPicturePath(url, userId, base(), p.bucket);
    const rows = await db.from('member_media_history').select('id,object_path,is_current,visibility').eq('user_id', userId).eq('kind', p.kind).eq('bucket', p.bucket).limit(500);
    if (rows.error) throw new Error('Your pictures could not be checked.');
    const { changes, add } = albumChanges(rows.data ?? [], path, !!url);
    for (const c of changes) {
      const { error } = await db.from('member_media_history').update(c.visibility ? { is_current: c.is_current, visibility: c.visibility } : { is_current: c.is_current }).eq('id', c.id).eq('user_id', userId);
      if (error) throw new Error('Your pictures could not be updated.');
    }
    changed += changes.length;
    if (!add) continue;
    // The upload time comes from the stored file itself; when it cannot be read it stays unknown, never estimated.
    const slash = add.lastIndexOf('/');
    const listed = await db.storage.from(p.bucket).list(add.slice(0, slash), { search: add.slice(slash + 1), limit: 5 });
    const file = (listed.data ?? []).find((f) => f.name === add.slice(slash + 1));
    if (!file) continue;
    const { error } = await db.from('member_media_history').upsert({ user_id: userId, kind: p.kind, bucket: p.bucket, object_path: add, uploaded_at: file.created_at ?? null, is_current: true, visibility: 'public', source: 'upload' }, { onConflict: 'bucket,object_path', ignoreDuplicates: true });
    if (error) throw new Error('Your new picture could not be added to Photos.');
    added = true;
  }
  return { added, changed };
}

/**
 * A cover photo the member is replacing stays in their Photos: its file is kept and recorded with its original date.
 * Returns false when it could not be recorded, so the caller removes the file as before and nothing is left untracked.
 */
export async function keepReplacedCover(db: Admin, userId: string, objectPath: string, uploadedAt: string | null): Promise<boolean> {
  if (!objectPath.startsWith(`${userId}/`) || objectPath.includes('..')) return false;
  const { error } = await db.from('member_media_history').upsert({ user_id: userId, kind: 'cover_photo', bucket: PRIVATE_PICTURE_BUCKET, object_path: objectPath, uploaded_at: uploadedAt, is_current: false, visibility: 'public', source: 'upload' }, { onConflict: 'bucket,object_path' });
  return !error;
}
/** A profile file the member deleted outright leaves the history too, so no record points at a missing picture. */
export async function forgetDeletedPicture(db: Admin, userId: string, objectPath: string) {
  await db.from('member_media_history').delete().eq('user_id', userId).eq('bucket', PRIVATE_PICTURE_BUCKET).eq('object_path', objectPath);
}

type HistoryRow = { id: string; user_id: string; kind: string; bucket: string; object_path: string; is_current: boolean; visibility: string };
const ROW = 'id,user_id,kind,bucket,object_path,is_current,visibility';
const OWN_ANNOUNCEMENTS = ['profile_picture', 'cover_photo', 'store_logo', 'store_banner'];

/**
 * Where else one stored picture is shown: as one of the account's three pictures, placed on the profile, in a
 * Community post the member made themselves, or on any other record (a listing, a review). The picture's own
 * automatic announcement does not count: it follows the picture.
 */
async function pictureUse(db: Admin, userId: string, bucket: string, objectPath: string) {
  const url = historyPublicUrl(base(), bucket, objectPath);
  const [profile, posts, slot, bound] = await Promise.all([
    db.from('profiles').select('avatar_url,store_logo_url,banner_url').eq('id', userId).maybeSingle(),
    db.from('posts').select('image_url,activity_kind').eq('user_id', userId).like('image_url', `${url}%`).is('deleted_at', null).limit(100),
    db.from('personal_social_media').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('object_path', objectPath),
    db.from('storage_media_bindings').select('parent_table,parent_id').eq('bucket_id', bucket).eq('object_path', objectPath).limit(50),
  ]);
  if (profile.error || posts.error || slot.error || bound.error) throw new Error('Your picture could not be checked. Please try again.');
  const inUse = [profile.data?.avatar_url, profile.data?.store_logo_url, profile.data?.banner_url].some((u) => typeof u === 'string' && u.split('?')[0] === url) || (slot.count ?? 0) > 0;
  // Its own announcement (profile picture, cover, store logo or banner update) follows the picture. Any other post
  // that shows this file, written by hand or made for the store's opening or design, still needs it where it is.
  const inCommunityPost = (posts.data ?? []).some((p) => (p.image_url ?? '').split('?')[0] === url && !OWN_ANNOUNCEMENTS.includes(p.activity_kind ?? ''));
  const elsewhere = (bound.data ?? []).some((b) => b.parent_table !== 'posts' && b.parent_table !== 'profiles');
  return { inUse, inCommunityPost, elsewhere };
}

export type SealResult = 'closed' | 'in_use' | 'kept';
/**
 * Closes the direct address of one hidden picture: the file moves from public storage into the member's private
 * storage and the record follows it. A picture still shown somewhere else is left where it is, so nothing else
 * breaks. The owner keeps seeing it through the media route, which checks who is asking every time.
 */
export async function sealHiddenPicture(db: Admin, userId: string, row: HistoryRow): Promise<SealResult> {
  if (row.user_id !== userId || row.is_current || row.visibility !== 'private') return 'kept';
  const to = sealedPath(userId, row.bucket, row.object_path);
  if (!to) return 'kept';
  const use = await pictureUse(db, userId, row.bucket, row.object_path);
  if (use.inUse || use.inCommunityPost || use.elsewhere) return 'in_use';
  const file = await db.storage.from(row.bucket).download(row.object_path);
  if (file.error || !file.data) throw new Error('The picture could not be read.');
  const copy = await db.storage.from(PRIVATE_PICTURE_BUCKET).upload(to, file.data, { contentType: file.data.type || 'application/octet-stream', upsert: true });
  if (copy.error) throw new Error('The picture could not be moved.');
  // The record moves only while the picture is still hidden and not in use: a change made meanwhile wins.
  const moved = await db.from('member_media_history').update({ bucket: PRIVATE_PICTURE_BUCKET, object_path: to }).eq('id', row.id).eq('user_id', userId).eq('is_current', false).eq('visibility', 'private').eq('bucket', row.bucket).select('id');
  if (moved.error || !moved.data?.length) { await db.storage.from(PRIVATE_PICTURE_BUCKET).remove([to]); return 'kept'; }
  const gone = await db.storage.from(row.bucket).remove([row.object_path]);
  if (gone.error) {
    await db.from('member_media_history').update({ bucket: row.bucket, object_path: row.object_path }).eq('id', row.id).eq('user_id', userId);
    await db.storage.from(PRIVATE_PICTURE_BUCKET).remove([to]);
    throw new Error('The public copy could not be removed.');
  }
  return 'closed';
}

/** Puts a hidden picture back at the address it had, then shows it again. Returns false when it was not a moved picture. */
async function reopenHiddenPicture(db: Admin, userId: string, row: HistoryRow): Promise<boolean> {
  const origin = row.bucket === PRIVATE_PICTURE_BUCKET ? sealedOrigin(userId, row.object_path) : null;
  if (!origin) return false;
  const file = await db.storage.from(PRIVATE_PICTURE_BUCKET).download(row.object_path);
  if (file.error || !file.data) throw new Error('The picture could not be read. Please try again.');
  const back = await db.storage.from(origin.bucket).upload(origin.path, file.data, { contentType: file.data.type || 'application/octet-stream', upsert: true });
  if (back.error) throw new Error('The picture could not be shown again. Please try again.');
  const moved = await db.from('member_media_history').update({ bucket: origin.bucket, object_path: origin.path, visibility: 'public' }).eq('id', row.id).eq('user_id', userId).select('id');
  if (moved.error || !moved.data?.length) { await db.storage.from(origin.bucket).remove([origin.path]); throw new Error('The picture could not be shown again. Please try again.'); }
  const cleared = await db.storage.from(PRIVATE_PICTURE_BUCKET).remove([row.object_path]);
  if (cleared.error) console.error('hidden picture copy left behind', row.id);
  return true;
}

/**
 * The owner hides or shows one earlier picture. Hiding also closes its direct address when the picture is not shown
 * anywhere else. `address` tells the owner what happened to it; the picture is hidden in the app either way.
 */
export async function setAlbumPictureVisibility(db: Admin, userId: string, id: string, visibility: 'public' | 'private') {
  const found = await db.from('member_media_history').select(ROW).eq('id', id).eq('user_id', userId).maybeSingle();
  if (found.error) throw new Error('Your picture could not be read. Please try again.');
  const row = found.data as HistoryRow | null;
  if (!row) return { ok: false as const, reason: 'Picture not found.' };
  if (row.is_current) return { ok: false as const, reason: 'This picture is in use now. Change or remove it first.' };
  if (visibility === 'public') {
    if (await reopenHiddenPicture(db, userId, row)) return { ok: true as const, address: 'open' as const };
    const shown = await db.from('member_media_history').update({ visibility: 'public' }).eq('id', id).eq('user_id', userId);
    if (shown.error) throw new Error('Could not change who sees this picture. Please try again.');
    return { ok: true as const, address: 'open' as const };
  }
  const hidden = await db.from('member_media_history').update({ visibility: 'private' }).eq('id', id).eq('user_id', userId).eq('is_current', false);
  if (hidden.error) throw new Error('Could not change who sees this picture. Please try again.');
  if (!(PUBLIC_PICTURE_BUCKETS as readonly string[]).includes(row.bucket)) return { ok: true as const, address: 'closed' as const };
  try {
    const sealed = await sealHiddenPicture(db, userId, { ...row, visibility: 'private' });
    return { ok: true as const, address: sealed === 'closed' ? 'closed' as const : sealed === 'in_use' ? 'in_use' as const : 'pending' as const };
  } catch (e) {
    console.error('hidden picture address not closed', id, e instanceof Error ? e.message : '');
    return { ok: true as const, address: 'pending' as const };
  }
}

/** Closes the direct address of every picture this member has hidden that is still in public storage. */
export async function sealHiddenPictures(db: Admin, userId: string) {
  const rows = await db.from('member_media_history').select(ROW).eq('user_id', userId).eq('visibility', 'private').eq('is_current', false).in('bucket', [...PUBLIC_PICTURE_BUCKETS]).limit(20);
  if (rows.error) return 0;
  let closed = 0;
  for (const r of (rows.data ?? []) as HistoryRow[]) {
    try { if (await sealHiddenPicture(db, userId, r) === 'closed') closed++; } catch (e) { console.error('hidden picture address not closed', r.id, e instanceof Error ? e.message : ''); }
  }
  return closed;
}

/**
 * Removes the record of a deleted picture and writes the permanent deletion record with it, in one step in the
 * database, so the picture can never be recorded again by recovery or synchronization. Until that database change
 * is approved and applied the record is simply removed, as before.
 */
async function forgetForever(db: Admin, userId: string, row: HistoryRow, origin: { bucket: string; path: string } | null): Promise<boolean> {
  const call = (db as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> }).rpc;
  const done = await call.call(db, 'delete_member_media', { _user: userId, _id: row.id, _origin_bucket: origin?.bucket ?? null, _origin_path: origin?.path ?? null });
  if (!done.error) return done.data === true;
  if (done.error.code !== 'PGRST202' && done.error.code !== '42883') return false;
  const del = await db.from('member_media_history').delete().eq('id', row.id).eq('user_id', userId);
  return !del.error;
}

/** The owner deletes one earlier picture from their album. The picture in use can never be deleted here. */
export async function removeAlbumPicture(db: Admin, userId: string, id: string) {
  const { data, error } = await db.from('member_media_history').select(ROW).eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error('Your picture could not be read. Please try again.');
  const row = data as HistoryRow | null;
  // A hidden picture is judged by the public place it came from: that is the address anything else would point at.
  const origin = row && row.bucket === PRIVATE_PICTURE_BUCKET ? sealedOrigin(userId, row.object_path) : null;
  const [here, there] = row ? await Promise.all([pictureUse(db, userId, row.bucket, row.object_path), origin ? pictureUse(db, userId, origin.bucket, origin.path) : null]) : [null, null];
  // In use: one of the account's three pictures, or a picture still placed on the profile (a cover or profile slot).
  const inUse = !!here?.inUse || !!there?.inUse;
  const check = albumDeleteCheck(row, userId, inUse, !!here?.inCommunityPost || !!there?.inCommunityPost);
  if (!check.ok) return check;
  if (!row) return { ok: false as const, reason: 'Picture not found.' };
  if (check.removeFile) {
    const gone = await db.storage.from(row.bucket).remove([row.object_path]);
    if (gone.error) throw new Error('The picture could not be deleted. Please try again.');
    // A hidden picture has no public copy left; if one is still there (an interrupted move), it goes too.
    if (origin) { const also = await db.storage.from(origin.bucket).remove([origin.path]); if (also.error) throw new Error('The picture could not be deleted. Please try again.'); }
  }
  if (!await forgetForever(db, userId, row, origin)) throw new Error('The picture could not be deleted. Please try again.');
  return { ok: true as const, fileRemoved: check.removeFile };
}

/**
 * Media route: may this viewer open one earlier picture? Read fresh on every request, so hiding or deleting a picture,
 * a block, a deactivation or a store losing approval takes effect at once. Returns the owner when allowed.
 */
export async function historyPictureAllowed(db: Admin, viewerId: string | null, bucket: string, objectPath: string): Promise<string | null> {
  const { data: row, error } = await db.from('member_media_history').select('user_id,kind,bucket,visibility,is_current').eq('bucket', bucket).eq('object_path', objectPath).maybeSingle();
  if (error || !row || !objectPath.startsWith(`${row.user_id}/`)) return null;
  const isOwner = !!viewerId && viewerId === row.user_id;
  let storeApproved = false, profileVisible = false;
  if (!isOwner) {
    if (row.kind === 'store_logo' || row.kind === 'store_banner') {
      const p = await db.from('profiles').select('is_seller,seller_status').eq('id', row.user_id).maybeSingle();
      storeApproved = !p.error && storeIsPublic(p.data);
    }
    if (row.kind === 'cover_photo') {
      const { relationship } = await import('./personalProfileVisitor.server');
      const { canSeeIdentity, mediaIdentityAudience } = await import('./personalProfileAudience');
      const ident = await db.from('personal_social_identities').select('audience').eq('user_id', row.user_id).maybeSingle();
      const audience = mediaIdentityAudience(ident.data, !!ident.error);
      const tier = await relationship(db, viewerId, row.user_id);
      profileVisible = !!audience && tier !== 'blocked' && canSeeIdentity(tier, audience);
    }
  }
  return historyPictureViewable(row, { isOwner, storeApproved, profileVisible }) ? row.user_id : null;
}
