import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { ALBUM_BUCKET, albumChanges, albumDeleteCheck, avatarPathFromUrl, type AlbumPicture } from './memberPhotoAlbum';
import { historyPublicUrl } from './memberMediaShare';

type Admin = SupabaseClient<Database>;
const base = () => process.env['SUPABASE_URL'] ?? '';

/** Earlier profile pictures a visitor may see: replaced pictures the member has not deleted or hidden. Paths never leave the server. */
export async function publicPictureAlbum(db: Admin, userId: string): Promise<AlbumPicture[]> {
  const { data, error } = await db.from('member_media_history').select('id,object_path,uploaded_at').eq('user_id', userId).eq('kind', 'profile_picture').eq('bucket', ALBUM_BUCKET).eq('visibility', 'public').eq('is_current', false).order('uploaded_at', { ascending: false, nullsFirst: false }).order('id').limit(60);
  if (error) return [];
  return (data ?? []).map((r) => ({ id: r.id, url: historyPublicUrl(base(), ALBUM_BUCKET, r.object_path), uploaded_at: r.uploaded_at }));
}

/** Makes the album agree with the member's picture in use now. userId must come from the verified session. */
export async function syncCurrentPicture(db: Admin, userId: string) {
  const profile = await db.from('profiles').select('avatar_url').eq('id', userId).maybeSingle();
  if (profile.error) throw new Error('Your picture could not be checked.');
  const path = avatarPathFromUrl(profile.data?.avatar_url, userId, base());
  const rows = await db.from('member_media_history').select('id,object_path,is_current,visibility').eq('user_id', userId).eq('kind', 'profile_picture').eq('bucket', ALBUM_BUCKET).limit(500);
  if (rows.error) throw new Error('Your pictures could not be checked.');
  const { changes, add } = albumChanges(rows.data ?? [], path);
  for (const c of changes) {
    const { error } = await db.from('member_media_history').update(c.visibility ? { is_current: c.is_current, visibility: c.visibility } : { is_current: c.is_current }).eq('id', c.id).eq('user_id', userId);
    if (error) throw new Error('Your pictures could not be updated.');
  }
  if (add) {
    // The upload time comes from the stored file itself; when it cannot be read it stays unknown, never estimated.
    const slash = add.lastIndexOf('/');
    const listed = await db.storage.from(ALBUM_BUCKET).list(add.slice(0, slash), { search: add.slice(slash + 1), limit: 5 });
    const file = (listed.data ?? []).find((f) => f.name === add.slice(slash + 1));
    if (!file) return { added: false, changed: changes.length };
    const { error } = await db.from('member_media_history').upsert({ user_id: userId, kind: 'profile_picture', bucket: ALBUM_BUCKET, object_path: add, uploaded_at: file.created_at ?? null, is_current: true, visibility: 'public', source: 'upload' }, { onConflict: 'bucket,object_path', ignoreDuplicates: true });
    if (error) throw new Error('Your new picture could not be added to Photos.');
  }
  return { added: !!add, changed: changes.length };
}

/** The owner deletes one earlier picture from their album. The picture in use can never be deleted here. */
export async function removeAlbumPicture(db: Admin, userId: string, id: string) {
  const { data: row, error } = await db.from('member_media_history').select('id,user_id,bucket,object_path,is_current').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error('Your picture could not be read. Please try again.');
  const url = row ? historyPublicUrl(base(), row.bucket, row.object_path) : '';
  const [profile, posts] = row ? await Promise.all([
    db.from('profiles').select('avatar_url,store_logo_url,banner_url').eq('id', userId).maybeSingle(),
    db.from('posts').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('image_url', url).is('deleted_at', null),
  ]) : [null, null];
  if (row && (profile?.error || posts?.error)) throw new Error('Your picture could not be checked. Please try again.');
  const inUse = !!row && [profile?.data?.avatar_url, profile?.data?.store_logo_url, profile?.data?.banner_url].some((u) => typeof u === 'string' && u.split('?')[0] === url);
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
