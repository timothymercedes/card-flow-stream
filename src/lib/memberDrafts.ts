import { z } from 'zod';

export const MEMBER_DRAFT_KINDS = ['post', 'reel', 'listing', 'vault'] as const;
export type MemberDraftKind = typeof MEMBER_DRAFT_KINDS[number];
export const memberDraftInput = z.object({
  id: z.string().uuid(), kind: z.enum(MEMBER_DRAFT_KINDS),
  fields: z.record(z.string(), z.json()).refine(value => new TextEncoder().encode(JSON.stringify(value)).length <= 60_000, 'Draft details are too large.'),
  version: z.number().int().min(0), requestId: z.string().uuid(),
}).strict();
export type MemberDraftInput = z.infer<typeof memberDraftInput>;
export type MemberDraft = { id: string; kind: MemberDraftKind; fields: MemberDraftInput['fields']; version: number; created_at: string; updated_at: string };
type DbError = { code?: string; message?: string } | null;
export type DraftDb = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError }> };
export type DraftAnswer<T> = { status: 'ok'; value: T } | { status: 'unavailable' } | { status: 'conflict' } | { status: 'error'; message: string };
function failure<T>(error: DbError): DraftAnswer<T> {
  if (error?.code === 'PGRST202' || error?.code === '42883' || (error?.code === '42501' && /^permission denied for function (read_member_drafts|save_member_draft|remove_member_draft)/.test(error.message ?? ''))) return { status: 'unavailable' };
  if (error?.message === 'Draft changed on another device' || error?.message === 'Draft was removed') return { status: 'conflict' };
  return { status: 'error', message: 'Your draft could not be saved. Please try again.' };
}
export async function loadMemberDrafts(db: DraftDb, kind: MemberDraftKind | null = null): Promise<DraftAnswer<MemberDraft[]>> {
  const { data, error } = await db.rpc('read_member_drafts', { _kind: kind });
  return error ? failure(error) : { status: 'ok', value: (data ?? []) as MemberDraft[] };
}
export async function saveMemberDraft(db: DraftDb, input: MemberDraftInput): Promise<DraftAnswer<MemberDraft>> {
  const parsed = memberDraftInput.safeParse(input);
  if (!parsed.success) return { status: 'error', message: 'Your draft details could not be accepted.' };
  const d = parsed.data;
  const { data, error } = await db.rpc('save_member_draft', { _id: d.id, _kind: d.kind, _fields: d.fields, _version: d.version, _request_id: d.requestId });
  return error ? failure(error) : data ? { status: 'ok', value: data as MemberDraft } : { status: 'error', message: 'Your draft could not be saved. Please try again.' };
}
export async function removeMemberDraft(db: DraftDb, id: string, version: number): Promise<DraftAnswer<boolean>> {
  if (!z.string().uuid().safeParse(id).success || !Number.isInteger(version) || version < 1) return { status: 'error', message: 'Your draft could not be removed.' };
  const { data, error } = await db.rpc('remove_member_draft', { _id: id, _version: version });
  return error ? failure(error) : { status: 'ok', value: data === true };
}