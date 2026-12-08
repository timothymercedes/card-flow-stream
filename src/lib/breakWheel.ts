import { callDatabaseStep, type DatabaseStepError } from './databaseStep';

export type BreakAnimationSlot = { slot_number: number; label: string; username: string };
export type BreakDraw = {
  draw_id: string;
  slot_number: number;
  slots: BreakAnimationSlot[];
  started_at: string;
  ends_at: string;
  settled_at: string | null;
  outcome: 'revealed' | 'unavailable' | null;
  preview: boolean;
};
export type BreakStepResult = { ok?: boolean; reason?: string; draw_id?: string; already_drawn?: boolean };
export type BreakStep = <T>(name: string, args: Record<string, unknown>) => Promise<{ data: T | null; error: DatabaseStepError }>;

// No browser draw or result write fallback, even when the reviewed step is not installed.
export async function requestBreakSpin(streamId: string, requestId: string, step: BreakStep = callDatabaseStep) {
  return step<BreakStepResult>('spin_break_wheel', { _stream_id: streamId, _request_id: requestId });
}
