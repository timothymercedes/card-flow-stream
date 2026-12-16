import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { canEndLiveSession, disableBroadcast, endedSessionPatch, settlementBeforeEnd } from './liveTermination';

export const endLiveSession = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ streamId: z.string().uuid(), reason: z.string().trim().min(3).max(300).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const active = await context.supabase.rpc('security_actor_active');
    if (active.error || active.data !== true) throw new Error('Active account required.');
    const { data: roles, error: rolesError } = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (rolesError) throw new Error('Could not check stream permissions.');
    const roleNames = (roles ?? []).map(role => role.role);
    const staff = roleNames.some(role => role === 'owner' || role === 'admin');
    if (staff) {
      const { assertStaffCodeUnlocked } = await import('./staffCode.server');
      await assertStaffCodeUnlocked(context.supabase);
    }
    // Privileged client is loaded only after verifying the existing staff role.
    const db = staff ? (await import('@/integrations/supabase/client.server')).supabaseAdmin : context.supabase;
    const { data: stream, error } = await db.from('live_streams').select('id,seller_id,status,mode,ends_at,ended_at,current_bidder_id,current_bid,winner_id,winning_bid').eq('id', data.streamId).maybeSingle();
    if (error || !stream || !canEndLiveSession(stream.seller_id, context.userId, roleNames)) throw new Error('Stream not found or permission denied.');
    if (staff && stream.seller_id !== context.userId && !data.reason) throw new Error('A reason is required to end another member’s stream.');
    // A buyer's winning bid is never dropped: decide what must be settled before the show closes.
    const staffEndingAnotherShow = staff && stream.seller_id !== context.userId;
    const step = stream.status === 'ended' ? { kind: 'none' as const } : settlementBeforeEnd(stream, { staffEndingAnotherShow, nowMs: Date.now() });
    // The seller's own auction keeps running (video included) until its timer finishes.
    if (step.kind === 'wait') throw new Error(`A bidder holds this round. Wait ${step.secondsLeft} seconds for the timer to finish, then end the show.`);
    const { data: credentials, error: credError } = await db.from('live_stream_credentials').select('cf_live_input_id').eq('stream_id', stream.id).maybeSingle();
    if (credError) throw new Error('Could not check the broadcast connection.');
    if (credentials?.cf_live_input_id) {
      const account = process.env['CLOUDFLARE_ACCOUNT_ID'];
      const token = process.env['CLOUDFLARE_STREAM_API_TOKEN'];
      if (!account || !token) throw new Error('Broadcast shutdown is not configured.');
      // Only inputs the app itself issued to this seller may reach the provider.
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const issued = await supabaseAdmin.from('stream_input_issuance').select('user_id').eq('live_input_id', credentials.cf_live_input_id.toLowerCase()).eq('user_id', stream.seller_id).maybeSingle();
      if (issued.error) throw new Error('Could not check the broadcast connection.');
      if (issued.data) await disableBroadcast(account, token, credentials.cf_live_input_id, stream.seller_id);
    }
    if (stream.status === 'ended') return { ended: true };
    // Preserve the existing auction settlement engine (it runs as the signed-in user). Flex never invokes it.
    if (step.kind === 'stuck') throw new Error('Broadcast stopped, but this round has a winning bidder and no timer. The show stays open for staff review so the bid is not lost.');
    if (step.kind === 'settle' || step.kind === 'force_settle') {
      const { error: finalError } = await (context.supabase.rpc as any)(step.kind === 'force_settle' ? 'admin_replay_finalize' : 'finalize_auction_round', { _stream_id: stream.id });
      if (finalError) throw new Error('Broadcast stopped, but the auction could not be finalized. Retry ending the stream.');
    }
    const patch = endedSessionPatch(new Date().toISOString());
    const { data: updated, error: updateError } = await db.from('live_streams').update(patch).eq('id', stream.id).neq('status', 'ended').select('id');
    if (updateError) {
      // The database refuses to close a show whose winning bidder is not settled (for example a bid that arrived a moment ago).
      if (updateError.code === '42501') throw new Error('Broadcast stopped, but a winning bid is still being settled. Retry ending the stream in a moment.');
      throw new Error('Broadcast stopped, but the session could not close. Retry ending the stream.');
    }
    // Smart Checkout: release unpaid wins and capture authorized ones now; the scheduled sweep repeats this safely if it fails.
    try { const smart = await import('./liveSmartCheckout.server'); if (await smart.smartCheckoutOn()) await smart.settleShow(stream.id); }
    catch (e) { console.error('Smart Checkout settlement at show end failed; the sweep will retry', (e as Error).message); }
    if (updated?.length && staff && stream.seller_id !== context.userId) {
      const { error: logError } = await (db.from('admin_action_log') as any).insert({ admin_id: context.userId, action: 'stream.ended', target_table: 'live_streams', target_id: stream.id, subject_user_id: stream.seller_id, before_state: { status: stream.status }, after_state: patch, reason: data.reason });
      if (logError) console.error('Stream-end audit could not be saved', logError.code);
    }
    return { ended: true };
  });

export const listActiveFlexSessions = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const active = await context.supabase.rpc('security_actor_active');
    if (active.error || active.data !== true) throw new Error('Active account required.');
    const { assertStaffCodeUnlocked } = await import('./staffCode.server');
    await assertStaffCodeUnlocked(context.supabase);
    const { data: roles } = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId).in('role', ['owner', 'admin']);
    if (!roles?.length) throw new Error('Admins only.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin.from('live_streams').select('id,title,status,seller_id').eq('mode', 'show_off').in('status', ['live', 'paused']).limit(100);
    if (error) throw new Error('Could not load Flex sessions.');
    return data ?? [];
  });