/** One stationary public note per show. Durations are every whole minute from 1 to 10. */
export const LIVE_NOTE_MINUTES = Array.from({ length: 10 }, (_, i) => i + 1);
export function validLiveNote(content: string, minutes: number): boolean {
  return content.trim().length > 0 && content.trim().length <= 200 && Number.isInteger(minutes) && minutes >= 1 && minutes <= 10;
}
export function noteSecondsLeft(expiresAt: string, serverNow: string, elapsedMs: number): number {
  const remaining = Date.parse(expiresAt) - Date.parse(serverNow) - Math.max(0, elapsedMs);
  return Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000)) : 0;
}
export function noteCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
export type LiveChatNote = {
  id: string; stream_id: string; author_id: string; author_username: string; content: string;
  created_at: string; expires_at: string; cleared_at: string | null;
};
