/** Sharing a picture a member uploaded earlier (profile picture, store logo or banner) to Community. */
export type MemberMediaKind = 'profile_picture' | 'cover_photo' | 'store_logo' | 'store_banner' | 'photo';
/** Only pictures kept in public storage can be shown in a Community post; private cover photos stay private. */
export const SHAREABLE_MEDIA_BUCKETS = ['avatars', 'listing-images'] as const;
export const isShareableBucket = (bucket: string) => (SHAREABLE_MEDIA_BUCKETS as readonly string[]).includes(bucket);
export const MEDIA_KIND_LABEL: Record<MemberMediaKind, string> = { profile_picture: 'Profile picture', cover_photo: 'Cover photo', store_logo: 'Store logo', store_banner: 'Store banner', photo: 'Photo' };
const UPDATE_LINE: Record<MemberMediaKind, string> = { profile_picture: 'Updated my profile picture', cover_photo: 'Updated my cover photo', store_logo: 'Updated my store logo', store_banner: 'Updated my store banner', photo: 'Shared a photo' };
export function originalDateText(uploadedAt: string | null): string | null {
  if (!uploadedAt) return null;
  const d = new Date(uploadedAt);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
/** The post text. The original date is added only when it is known; a date is never made up. */
export function mediaUpdateCaption(kind: MemberMediaKind, uploadedAt: string | null) {
  const date = originalDateText(uploadedAt);
  return date ? `${UPDATE_LINE[kind]} · Originally ${date}` : UPDATE_LINE[kind];
}
export function historyPublicUrl(base: string, bucket: string, objectPath: string) {
  return `${base.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}
