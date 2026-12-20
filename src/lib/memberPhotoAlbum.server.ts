import { publicActivityRows } from './publicActivityPosts.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { ACCOUNT_PICTURES, ALBUM_BUCKET, PRIVATE_PICTURE_BUCKET, STORE_PICTURE_BUCKET, albumChanges, albumDeleteCheck, historyPictureViewable, ownedPicturePath, storeIsPublic, type AlbumKind, type AlbumPicture } from './memberPhotoAlbum';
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

/** The owner deletes one earlier picture from their album. The picture in use can never be deleted here. */
export async function removeAlbumPicture(db: Admin, userId: string, id: string) {
  const { data: row, error } = await db.from('member_media_history').select('id,user_id,kind,bucket,object_path,is_current').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error('Your picture could not be read. Please try again.');
  const url = row ? historyPublicUrl(base(), row.bucket, row.object_path) : '';
  const [profile, posts, slot] = row ? await Promise.all([
    db.from('profiles').select('avatar_url,store_logo_url,banner_url').eq('id', userId).maybeSingle(),
    // Only a post the member made themselves keeps the file; the automatic picture post disappears with the picture.
    db.from('posts').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('image_url', url).is('deleted_at', null).is('activity_kind', null),
    db.from('personal_social_media').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('object_path', row.object_path),
  ]) : [null, null, null];
  if (row && (profile?.error || posts?.error || slot?.error)) throw new Error('Your picture could not be checked. Please try again.');
  // In use: one of the account's three pictures, or a picture still placed on the profile (a cover or profile slot).
  const inUse = !!row && ([profile?.data?.avatar_url, profile?.data?.store_logo_url, profile?.data?.banner_url].some((u) => typeof u === 'string' && u.split('?')[0] === url) || (slot?.count ?? 0) > 0);
  const check = albumDeleteCheck(row, userId, inUse, (posts?.count ?? 0) > 0);
  if (!check.ok) return check;
  if (!row) return { ok: false as const, reason: 'Picture not found.' };
  if (check.removeFile) {
    const gone = await db.storage.from(row.bucket).remove([row.object_path]);
    if (gone.error) throw new Error('The picture could not be deleted. Please try again.');
  }
  const del = await db.from('member_media_history').delete().eq('id', row.id).eq('user_id', userId);
  if (del.error) throw new Error('The picture could not be deleted. Please try again.');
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
