import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { parseBroadcastStats } from './broadcastStats';
import { showDurationSeconds, summarizeShowOrders, type ShowOrderRow, type ShowSummary } from './liveShowSummary';

/** The host's own end-of-show figures, read as the signed-in host so the database decides what they may see. */
export const getShowSummary = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ streamId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<ShowSummary> => {
    const db = context.supabase;
    const { data: stream, error } = await db.from('live_streams').select('id,seller_id,title,mode,started_at,ended_at,created_at').eq('id', data.streamId).maybeSingle();
    if (error || !stream || stream.seller_id !== context.userId) throw new Error('Show not found.');
    const since = stream.started_at ?? stream.created_at;
    const until = stream.ended_at ?? new Date().toISOString();
    const [orders, tips, followers, saved] = await Promise.all([
      db.from('orders').select('amount,quantity,payment_status,status,commission_amount,commission_rate,seller_processing_fee_cents,seller_payout_amount,shipped_at,is_giveaway').eq('stream_id', stream.id).eq('seller_id', context.userId).limit(1000),
      db.from('stream_tips').select('streamer_payout,status').eq('stream_id', stream.id).eq('seller_id', context.userId).limit(1000),
      db.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', context.userId).gte('created_at', since).lte('created_at', until),
      db.rpc('broadcast_viewer_stats', { _stream_id: stream.id }),
    ]);
    const stats = parseBroadcastStats(saved.data, !!saved.error);
    if (orders.error) throw new Error('Show sales could not be loaded.');
    const paidTips = (tips.data ?? []).filter((t) => t.status === 'paid' || t.status === 'succeeded');
    return {
      streamId: stream.id, title: stream.title ?? 'Live show', flex: stream.mode === 'show_off',
      ...summarizeShowOrders((orders.data ?? []) as ShowOrderRow[]),
      tipsCents: paidTips.reduce((sum, t) => sum + Math.round(Number(t.streamer_payout ?? 0) * 100), 0), tipCount: paidTips.length,
      // Saved as each signed-in viewer arrives; shows from before recording began stay unrecorded (a dash, never zero).
      viewers: stats.viewers, peakViewers: stats.peakViewers,
      newFollowers: followers.error ? null : followers.count ?? 0,
      durationSeconds: showDurationSeconds(stream.started_at, stream.ended_at),
    };
  });
