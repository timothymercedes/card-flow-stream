import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { checkedObsActivation, checkedObsDefaultsSave, ownerObsProfile, OBS_PROFILE_COLUMNS, OBS_DEFAULTS_ERROR } from './obsLifecycle';
import { ingestConnectedFields } from './liveIngest';

export const readOwnObsProfile = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.from('obs_profiles').select(OBS_PROFILE_COLUMNS).eq('user_id', context.userId).maybeSingle();
    if (error || (data && !ownerObsProfile(context.userId, data))) throw new Error('Your OBS profile could not be verified. Please retry.');
    return ownerObsProfile(context.userId, data);
  });

export const saveOwnObsDefaults = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    default_title: z.string().max(80).nullable().optional(), default_category: z.string().nullable().optional(),
    default_tcg_tags: z.array(z.string()).optional(), default_stream_type: z.string().optional(), preferred_method: z.string().optional(),
  }).strict().parse(input))
  .handler(async ({ data, context }) => {
    if (!Object.keys(data).length) throw new Error(OBS_DEFAULTS_ERROR);
    return checkedObsDefaultsSave(context.userId, data, {
      write: async () => await context.supabase.from('obs_profiles').update(data).eq('user_id', context.userId),
      read: async () => {
        const result = await context.supabase.from('obs_profiles').select(OBS_PROFILE_COLUMNS).eq('user_id', context.userId).single();
        if (result.error) throw new Error(OBS_DEFAULTS_ERROR);
        return result.data;
      },
    });
  });

export const activateOwnObsStream = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ streamId: z.string().uuid(), inputId: z.string().regex(/^[a-f0-9]{32}$/i) }).strict().parse(input))
  .handler(async ({ data, context }) => checkedObsActivation(context.userId, data.inputId, {
    read: async () => {
      const stream = await context.supabase.from('live_streams').select('seller_id,status,started_at').eq('id', data.streamId).eq('seller_id', context.userId).maybeSingle();
      if (stream.error || !stream.data) return null;
      const credential = await context.supabase.from('live_stream_credentials' as any).select('cf_live_input_id,cf_whip_url').eq('stream_id', data.streamId).maybeSingle();
      if (credential.error || !credential.data || typeof credential.data !== 'object') return null;
      const privateRow = credential.data as unknown as Record<string, unknown>;
      if (typeof privateRow['cf_live_input_id'] !== 'string' || privateRow['cf_whip_url'] !== null) return null;
      return { sellerId: stream.data.seller_id, status: stream.data.status, inputId: privateRow['cf_live_input_id'],
        browserPublishing: false, startedAt: stream.data.started_at };
    },
    probe: async () => {
      const result = await context.supabase.functions.invoke('obs-status', { body: { live_input_id: data.inputId } });
      return result.error ? null : result.data;
    },
    activate: async (previousStatus, startedAt) => {
      const result = await context.supabase.from('live_streams').update({ ...ingestConnectedFields(startedAt ?? new Date().toISOString()),
        ...(previousStatus === 'paused' ? { pause_until: null, pause_message: null, pause_started_at: null, ended_at: null } : {}) })
        .eq('id', data.streamId).eq('seller_id', context.userId).eq('status', previousStatus).select('id,status,is_active').maybeSingle();
      return !result.error && result.data?.id === data.streamId && result.data.status === 'live' && result.data.is_active === true;
    },
  }));