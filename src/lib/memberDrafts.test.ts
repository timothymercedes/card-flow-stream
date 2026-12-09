import { describe, expect, it, vi } from 'vitest';
import { loadMemberDrafts, memberDraftInput, removeMemberDraft, saveMemberDraft, type DraftDb, type MemberDraftInput } from './memberDrafts';
const input: MemberDraftInput = { id: 'aaaaaaaa-0000-4000-8000-000000000001', kind: 'post', fields: { caption: 'Private draft' }, version: 0, requestId: 'aaaaaaaa-0000-4000-8000-000000000002' };
describe('account draft boundary', () => {
  it('supports all four approved draft kinds', () => {
    for (const kind of ['post', 'reel', 'listing', 'vault']) expect(memberDraftInput.safeParse({ ...input, kind }).success).toBe(true);
  });
  it('refuses caller-chosen owner identities', () => expect(memberDraftInput.safeParse({ ...input, userId: 'another-member' }).success).toBe(false));
  it('does not send invalid or oversized draft data', async () => {
    const rpc = vi.fn();
    expect((await saveMemberDraft({ rpc } as DraftDb, { ...input, fields: { caption: 'x'.repeat(60_001) } })).status).toBe('error');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('carries revision and retry identity without an owner argument', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: input.id, version: 1 }, error: null });
    await saveMemberDraft({ rpc }, input);
    expect(rpc).toHaveBeenCalledWith('save_member_draft', { _id: input.id, _kind: 'post', _fields: input.fields, _version: 0, _request_id: input.requestId });
  });
  it('missing schema never reports account saving as successful', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    expect((await saveMemberDraft({ rpc }, input)).status).toBe('unavailable');
    expect((await loadMemberDrafts({ rpc })).status).toBe('unavailable');
  });
  it('preserves another-device conflicts as conflicts', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '40001', message: 'Draft changed on another device' } });
    expect((await saveMemberDraft({ rpc }, input)).status).toBe('conflict');
  });
  it('requires a known saved revision to remove', async () => {
    const rpc = vi.fn(); expect((await removeMemberDraft({ rpc } as DraftDb, input.id, 0)).status).toBe('error'); expect(rpc).not.toHaveBeenCalled();
  });
});