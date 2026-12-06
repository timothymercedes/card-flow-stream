import { z } from 'zod';
export const personalLookInput = z.object({ profile_layout: z.enum(['classic','centered','compact']), profile_cover_position: z.number().min(0).max(100) }).strict();
export const PERSONAL_MEDIA_SETUP_MESSAGE = 'Image saving and removal are locked until private-media validation, moderation and atomic replacement are reviewed. You can preview edits; no image has been uploaded or removed.';
export function assertPersonalMediaReady(): never { throw new Error(PERSONAL_MEDIA_SETUP_MESSAGE); }

/** Profile picture and cover slots are the owner's own to change; only post attachments stay behind the review gate. */
export const OWNER_IMAGE_SLOTS = ['avatar', 'cover0', 'cover1', 'cover2'] as const;
export const isOwnerImageSlot = (slot: string) => (OWNER_IMAGE_SLOTS as readonly string[]).includes(slot);
export function assertPersonalSlotReady(slot: string, kind: string = 'image') {
  if (!isOwnerImageSlot(slot)) assertPersonalMediaReady();
  if (kind !== 'image') throw new Error('Profile pictures and covers must be images.');
}
