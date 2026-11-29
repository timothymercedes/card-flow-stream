import { z } from 'zod';
export const personalLookInput = z.object({ profile_layout: z.enum(['classic','centered','compact']), profile_cover_position: z.number().min(0).max(100) }).strict();
export const PERSONAL_MEDIA_SETUP_MESSAGE = 'Image saving and removal are locked until private-media validation, moderation and atomic replacement are reviewed. You can preview edits; no image has been uploaded or removed.';
export function assertPersonalMediaReady(): never { throw new Error(PERSONAL_MEDIA_SETUP_MESSAGE); }
