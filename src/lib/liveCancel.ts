// Removing a show that never started (setup failed half-way) goes only through the
// database routine cancel_unstarted_stream, which re-checks the seller and that the
// show has no bids or orders. There is deliberately no direct-delete fallback: when
// the routine is unavailable or refuses, the caller is told and nothing is removed.
export type CancelRpc = (
  fn: 'cancel_unstarted_stream',
  args: { _stream_id: string },
) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

export class CancelUnstartedStreamError extends Error {
  readonly reason: 'unavailable' | 'refused' | 'failed';
  constructor(reason: 'unavailable' | 'refused' | 'failed', message: string) {
    super(message);
    this.name = 'CancelUnstartedStreamError';
    this.reason = reason;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function cancelUnstartedStreamSafe(rpc: CancelRpc, streamId: string): Promise<{ deleted: boolean }> {
  if (!UUID.test(streamId)) throw new CancelUnstartedStreamError('failed', 'The show could not be identified.');
  let result: { data: unknown; error: { code?: string; message?: string } | null };
  try {
    result = await rpc('cancel_unstarted_stream', { _stream_id: streamId });
  } catch {
    throw new CancelUnstartedStreamError('failed', 'The show could not be removed. Please retry.');
  }
  const { data, error } = result;
  if (error) {
    // PGRST202 / 42883: the routine is not installed in this database yet.
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new CancelUnstartedStreamError('unavailable', 'Removing an unstarted show is not available yet.');
    }
    if (error.code === '42501') {
      throw new CancelUnstartedStreamError('refused', 'This show has already started or has bids, so it was not removed.');
    }
    throw new CancelUnstartedStreamError('failed', 'The show could not be removed. Please retry.');
  }
  const row = data as { ok?: unknown; deleted?: unknown } | null;
  if (!row || row.ok !== true || typeof row.deleted !== 'boolean') {
    throw new CancelUnstartedStreamError('failed', 'The show could not be removed. Please retry.');
  }
  return { deleted: row.deleted };
}
