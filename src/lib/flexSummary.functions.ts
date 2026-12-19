import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { showDurationSeconds } from './liveShowSummary';
import { combineShoutOutFigures, summarizePromotions, summarizeShoutOuts, type FlexBroadcastRow, type FlexSummary } from './flexSummary';

/** The host's own Flex Live figures, read as the signed-in host so the database decides what they may see. */
export const getFlexSummary = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ streamId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<FlexSummary> => {
    const db = context.supabase;
    const { data: stream, error } = await db.from('live_streams').select('id,seller_id,title,mode,status,started_at,ended_at,created_at').eq('id', data.streamId).maybeSingle();
    if (error || !stream || stream.seller_id !== context.userId || stream.mode !== 'show_off') throw new Error('Flex broadcast not found.');
    const since = stream.started_at ?? stream.created_at;
    const until = stream.ended_at ?? new Date().toISOString();
    const [shoutOuts, messages, paidMessages, followers, reactions, chat, promotions] = await Promise.all([
      db.from('stream_tips').select('streamer_payout,status', { count: 'exact' }).eq('stream_id', stream.id).eq('seller_id', context.userId).in('status', ['paid', 'succeeded']).limit(1000),
      db.from('stream_shoutouts').select('id', { count: 'exact', head: true }).eq('stream_id', stream.id).eq('seller_id', context.userId),
      db.from('stream_shoutouts').select('id', { count: 'exact', head: true }).eq('stream_id', stream.id).eq('seller_id', context.userId).in('status', ['paid', 'succeeded']),
      db.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', context.userId).gte('created_at', since).lte('created_at', until),
      db.from('stream_reactions').select('id', { count: 'exact', head: true }).eq('stream_id', stream.id),
      db.from('chat_messages').select('id', { count: 'exact', head: true }).eq('stream_id', stream.id).eq('audience', 'public').eq('is_system', false).is('deleted_at', null),
      db.from('stream_promotions').select('amount,status,duration_seconds').eq('stream_id', stream.id).limit(500),
    ]);
    const tips = shoutOuts.error ? null : summarizeShoutOuts(shoutOuts.data ?? []);
    const so = combineShoutOutFigures({
      tipCount: shoutOuts.error ? null : shoutOuts.count,
      messageCount: messages.error ? null : messages.count,
      paidMessageCount: paidMessages.error ? null : paidMessages.count,
      tipEarningsCents: tips && shoutOuts.count === tips.count ? tips.earningsCents : null,
    });
    return {
      streamId: stream.id, title: stream.title ?? 'Flex Live', status: stream.status ?? '', startedAt: stream.started_at, endedAt: stream.ended_at,
      durationSeconds: showDurationSeconds(stream.started_at, stream.ended_at),
      // Viewer records are removed as each viewer leaves, so neither the total nor the highest number at one
      // moment exists after a broadcast. Both stay unrecorded (never zero) until the viewer-statistics change.
      viewers: null, peakViewers: null,
      newFollowers: followers.error ? null : followers.count ?? 0,
      // Stage membership is deleted on departure; it is not guest history.
      guests: null,
      shoutOutCount: so.count, shoutOutEarningsCents: so.earningsCents,
      reactions: reactions.error ? null : reactions.count ?? 0,
      chatMessages: chat.error ? null : chat.count ?? 0,
      promotion: promotions.error ? null : summarizePromotions(promotions.data ?? []),
    };
  });

/** The signed-in member's own Flex broadcasts, newest first. */
export const listFlexBroadcasts = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FlexBroadcastRow[]> => {
    const { data, error } = await context.supabase.from('live_streams').select('id,title,status,started_at,ended_at,created_at').eq('seller_id', context.userId).eq('mode', 'show_off').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30);
    if (error) throw new Error('Your Flex broadcasts could not be loaded.');
    return (data ?? []).map((s) => ({ id: s.id, title: s.title ?? 'Flex Live', status: s.status ?? '', startedAt: s.started_at ?? s.created_at, endedAt: s.ended_at }));
  });
