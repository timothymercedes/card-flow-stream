import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { requestBreakSpin, type BreakDraw, type BreakStepResult } from '@/lib/breakWheel';
import { callDatabaseStep, databaseStepMessage, isMissingDatabaseStep } from '@/lib/databaseStep';

export function useBreakWheel(streamId: string, viewerId: string | undefined, isHost: boolean, sourceStartedAt: string | null, sourceSpinning: boolean) {
  const [draw, setDraw] = useState<BreakDraw | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const request = useRef<string | null>(null);
  const scope = useRef(`${streamId}|${viewerId ?? ''}`);
  scope.current = `${streamId}|${viewerId ?? ''}`;

  useEffect(() => {
    let active = true;
    setDraw(null);
    request.current = null;
    sending.current = false;
    setBusy(false);
    if (!sourceStartedAt) return;
    const read = async () => {
      const result = await callDatabaseStep<BreakDraw>('read_break_wheel', { _stream_id: streamId });
      if (active) setDraw(result.error ? null : result.data);
    };
    void read();
    const interval = sourceSpinning ? setInterval(() => void read(), 2000) : undefined;
    return () => { active = false; if (interval) clearInterval(interval); };
  }, [streamId, viewerId, sourceStartedAt, sourceSpinning]);

  useEffect(() => {
    if (!isHost || !draw || draw.settled_at) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const drawId = draw.draw_id;
    const settle = async () => {
      const result = await callDatabaseStep<BreakStepResult>('settle_break_wheel', { _stream_id: streamId, _draw_id: drawId });
      if (!active) return;
      if (result.error) {
        toast.error(databaseStepMessage(result.error, 'The break result could not be confirmed. Reopen the show to retry.'));
        return;
      }
      if (result.data?.reason === 'still_spinning') { timer = setTimeout(() => void settle(), 1000); return; }
      const read = await callDatabaseStep<BreakDraw>('read_break_wheel', { _stream_id: streamId });
      if (active) setDraw(read.error ? null : read.data);
    };
    timer = setTimeout(() => void settle(), Math.max(0, Date.parse(draw.ends_at) - Date.now()) + 200);
    return () => { active = false; clearTimeout(timer); };
  }, [draw?.draw_id, draw?.ends_at, draw?.settled_at, isHost, streamId, viewerId]);

  async function start() {
    if (!isHost || sending.current) return;
    sending.current = true;
    setBusy(true);
    const currentScope = scope.current;
    request.current ??= crypto.randomUUID();
    try {
      const result = await requestBreakSpin(streamId, request.current);
      if (scope.current !== currentScope) return;
      if (result.error) {
        toast.error(isMissingDatabaseStep(result.error) ? 'Break reveals are unavailable until the approved security update is installed.' : databaseStepMessage(result.error, 'The break reveal could not be started.'));
        return;
      }
      if (!result.data?.ok) { toast.error('Finish and close the current break reveal first.'); return; }
      request.current = null;
      const read = await callDatabaseStep<BreakDraw>('read_break_wheel', { _stream_id: streamId });
      if (scope.current === currentScope) setDraw(read.error ? null : read.data);
    } catch {
      if (scope.current === currentScope) toast.error('Connection interrupted. Retry to recover the same break reveal.');
    } finally {
      if (scope.current === currentScope) { sending.current = false; setBusy(false); }
    }
  }

  async function close() {
    if (!isHost || !draw?.settled_at) return;
    const currentScope = scope.current;
    const result = await callDatabaseStep<BreakStepResult>('dismiss_break_wheel', { _stream_id: streamId, _draw_id: draw.draw_id });
    if (scope.current !== currentScope) return;
    if (result.error) return toast.error(databaseStepMessage(result.error, 'The reveal could not be closed.'));
    if (result.data?.ok) setDraw(null);
  }

  return { draw, busy, start, close };
}
