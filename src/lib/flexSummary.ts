import { tx } from './phase2Text';
/**
 * End-of-broadcast figures for Flex Live. Flex Live is social: no sales, orders, shipping or Seller Hub figures
 * belong here. Every number comes from saved records; a figure that was never recorded stays null and is shown
 * as "Not recorded", never as zero.
 */
export type FlexSummary = {
  streamId: string; title: string; status: string; startedAt: string | null; endedAt: string | null;
  durationSeconds: number | null;
  viewers: number | null; peakViewers: number | null; newFollowers: number | null; guests: number | null;
  shoutOutCount: number | null; shoutOutEarningsCents: number | null;
  reactions: number | null; chatMessages: number | null;
  promotion: { count: number; paidCents: number; seconds: number } | null;
};
export type FlexBroadcastRow = { id: string; title: string; status: string; startedAt: string | null; endedAt: string | null };

type ShoutOutRow = { status: string | null; streamer_payout: number | string | null };
type PromotionRow = { status: string | null; amount: number | string | null; duration_seconds: number | null };
const cents = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100) || 0;
const paid = (status: string | null) => status === 'paid' || status === 'succeeded';

/** Paid Shout Outs only; the earnings are the host's share already stamped on each one by the existing rules. */
export function summarizeShoutOuts(rows: readonly ShoutOutRow[]) {
  const kept = rows.filter((r) => paid(r.status));
  return { count: kept.length, earningsCents: kept.reduce((sum, r) => sum + cents(r.streamer_payout), 0) };
}
/** Message Shout Outs record receipt, not host earnings. Never turn their requested amounts into income. */
export function combineShoutOutFigures(input: {
  tipCount: number | null; messageCount: number | null;
  paidMessageCount: number | null; tipEarningsCents: number | null;
}) {
  return {
    count: input.tipCount == null || input.messageCount == null ? null : input.tipCount + input.messageCount,
    // The message table has no recorded host share, even if marked paid.
    earningsCents: input.paidMessageCount === 0 ? input.tipEarningsCents : null,
  };
}
/** Paid promotions of this broadcast; null when there were none, so the summary leaves the line out. */
export function summarizePromotions(rows: readonly PromotionRow[]) {
  const kept = rows.filter((r) => paid(r.status));
  if (!kept.length) return null;
  return { count: kept.length, paidCents: kept.reduce((s, r) => s + cents(r.amount), 0), seconds: kept.reduce((s, r) => s + Math.max(0, Number(r.duration_seconds ?? 0)), 0) };
}
/** Distinct guests who joined on camera or microphone, never counting the host. */
export function countGuests(rows: readonly { user_id: string | null }[], hostId: string) {
  return new Set(rows.map((r) => r.user_id).filter((id): id is string => !!id && id !== hostId)).size;
}
export const NOT_RECORDED = 'Not recorded';
export const statText = (n: number | null) => (n == null ? tx(NOT_RECORDED) : n.toLocaleString('en-US'));
export const flexMoney = (c: number | null) => (c == null ? tx(NOT_RECORDED) : `$${(c / 100).toFixed(2)}`);
export function flexDuration(seconds: number | null) {
  if (seconds == null) return tx(NOT_RECORDED);
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
}
/** Text a host may share. Only recorded figures appear, and never money. */
export function flexRecapText(s: FlexSummary) {
  const parts = [`Flex Live recap: ${s.title}`];
  if (s.durationSeconds != null) parts.push(`Live for ${flexDuration(s.durationSeconds)}`);
  if (s.viewers != null && s.viewers > 0) parts.push(`${statText(s.viewers)} viewers`);
  if (s.guests != null && s.guests > 0) parts.push(`${s.guests} guest${s.guests === 1 ? '' : 's'} on camera`);
  if (s.reactions != null && s.reactions > 0) parts.push(`${statText(s.reactions)} reactions`);
  if (s.chatMessages != null && s.chatMessages > 0) parts.push(`${statText(s.chatMessages)} chat messages`);
  return parts.join(' · ');
}
