import { describe, expect, it, vi } from 'vitest';
import { cancelUnstartedStreamSafe, CancelUnstartedStreamError, type CancelRpc } from './liveCancel';

const ID = '11111111-1111-4111-8111-111111111111';
const rpcReturning = (value: { data: unknown; error: { code?: string; message?: string } | null }) =>
  vi.fn<CancelRpc>(async () => value);

describe('cancelUnstartedStreamSafe', () => {
  it('calls only the reviewed routine with the show id', async () => {
    const rpc = rpcReturning({ data: { ok: true, deleted: true }, error: null });
    await expect(cancelUnstartedStreamSafe(rpc, ID)).resolves.toEqual({ deleted: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('cancel_unstarted_stream', { _stream_id: ID });
  });

  it('treats an already-removed show as done, so a retry is harmless', async () => {
    const rpc = rpcReturning({ data: { ok: true, deleted: false, reason: 'not_found' }, error: null });
    await expect(cancelUnstartedStreamSafe(rpc, ID)).resolves.toEqual({ deleted: false });
  });

  it('fails closed when the routine is not installed (no direct delete is attempted)', async () => {
    for (const code of ['PGRST202', '42883']) {
      const rpc = rpcReturning({ data: null, error: { code, message: 'not found' } });
      await expect(cancelUnstartedStreamSafe(rpc, ID)).rejects.toMatchObject({ reason: 'unavailable' });
      expect(rpc).toHaveBeenCalledTimes(1);
    }
  });

  it('reports a refusal for a show that started or has bids', async () => {
    const rpc = rpcReturning({ data: null, error: { code: '42501', message: 'refused' } });
    await expect(cancelUnstartedStreamSafe(rpc, ID)).rejects.toMatchObject({ reason: 'refused' });
  });

  it('fails on any other error, a thrown call, or an unexpected answer', async () => {
    await expect(cancelUnstartedStreamSafe(rpcReturning({ data: null, error: { code: '57014' } }), ID)).rejects.toBeInstanceOf(CancelUnstartedStreamError);
    await expect(cancelUnstartedStreamSafe(vi.fn<CancelRpc>(async () => { throw new Error('network'); }), ID)).rejects.toMatchObject({ reason: 'failed' });
    for (const data of [null, {}, { ok: false, deleted: true }, { ok: true, deleted: 'yes' }, true]) {
      await expect(cancelUnstartedStreamSafe(rpcReturning({ data, error: null }), ID)).rejects.toMatchObject({ reason: 'failed' });
    }
  });

  it('never calls the database for a value that is not a show id', async () => {
    const rpc = rpcReturning({ data: { ok: true, deleted: true }, error: null });
    for (const bad of ['', 'abc', `${ID}' or 1=1`, '*']) {
      await expect(cancelUnstartedStreamSafe(rpc, bad)).rejects.toMatchObject({ reason: 'failed' });
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});
