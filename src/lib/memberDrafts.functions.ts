import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { loadMemberDrafts, memberDraftInput, MEMBER_DRAFT_KINDS, removeMemberDraft, saveMemberDraft, type DraftDb } from './memberDrafts';

/** Caller-only draft RPCs. Missing reviewed schema is unavailable, never a pretend account save. */
export const readOwnDrafts = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ kind: z.enum(MEMBER_DRAFT_KINDS).nullable() }).strict().parse(input))
  .handler(({ data, context }) => loadMemberDrafts(context.supabase as unknown as DraftDb, data.kind));
export const saveOwnDraft = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => memberDraftInput.parse(input))
  .handler(({ data, context }) => saveMemberDraft(context.supabase as unknown as DraftDb, data));
export const removeOwnDraft = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), version: z.number().int().min(1) }).strict().parse(input))
  .handler(({ data, context }) => removeMemberDraft(context.supabase as unknown as DraftDb, data.id, data.version));