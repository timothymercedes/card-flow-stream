export type ProvisionedLiveInput = {
  live_input_id: string;
  rtmps_url: string;
  stream_key: string;
  hls_url: string;
  whip_url: string;
};

export function parseProvisionedLiveInput(value: unknown): ProvisionedLiveInput {
  if (!value || typeof value !== 'object') throw new Error('The broadcast provider returned an invalid setup.');
  const input = value as Record<string, unknown>;
  const read = (key: keyof ProvisionedLiveInput) => typeof input[key] === 'string' ? input[key].trim() : '';
  const result = {
    live_input_id: read('live_input_id'),
    rtmps_url: read('rtmps_url'),
    stream_key: read('stream_key'),
    hls_url: read('hls_url'),
    whip_url: read('whip_url'),
  };
  if (!/^[a-f0-9]{32}$/i.test(result.live_input_id) || !result.rtmps_url.startsWith('rtmps://') || !result.stream_key) {
    throw new Error('The broadcast provider returned incomplete connection credentials.');
  }
  for (const key of ['hls_url', 'whip_url'] as const) {
    try { new URL(result[key]); } catch { throw new Error('The broadcast provider returned an invalid playback or publish URL.'); }
  }
  if (!result.hls_url.startsWith('https://') || !result.whip_url.startsWith('https://') || !result.whip_url.includes('/webRTC/publish')) {
    throw new Error('The broadcast provider returned an invalid playback or publish URL.');
  }
  // Viewers play from the same Cloudflare address the broadcast is sent to. Saved setups made before Dec 17 2026
  // carry a playback address built from the account ID, which answers "not found" and leaves viewers waiting, so
  // the address is corrected here from the broadcast's own address; anything else that disagrees is refused.
  const whipHost = new URL(result.whip_url).hostname.toLowerCase();
  if (new URL(result.hls_url).hostname.toLowerCase() !== whipHost) {
    if (!/^customer-[a-z0-9]{8,40}\.cloudflarestream\.com$/.test(whipHost)) {
      throw new Error('The broadcast provider returned a playback address that does not match the broadcast.');
    }
    result.hls_url = `https://${whipHost}/${result.live_input_id}/manifest/video.m3u8`;
  }
  return result;
}

export function privateCredentialRow(streamId: string, input: ProvisionedLiveInput) {
  return {
    stream_id: streamId,
    cf_live_input_id: input.live_input_id,
    cf_rtmps_url: input.rtmps_url,
    cf_stream_key: input.stream_key,
    cf_whip_url: input.whip_url,
  };
}

export function publicPlaybackFields(input: ProvisionedLiveInput) {
  return { cf_playback_hls: input.hls_url };
}

/** OBS already owns WHIP in its owner-only profile. Do not auto-start a competing browser publisher. */
export function obsCredentialRow(streamId: string, profile: {
  cf_live_input_id: string | null; cf_rtmps_url: string | null; cf_stream_key: string | null;
}) {
  return { stream_id: streamId, cf_live_input_id: profile.cf_live_input_id,
    cf_rtmps_url: profile.cf_rtmps_url, cf_stream_key: profile.cf_stream_key, cf_whip_url: null };
}

export async function disableProvisionedInput(
  inputId: string,
  invoke: (name: string, options: { body: { disable_input_id: string } }) => Promise<{ data?: unknown; error?: { message?: string } | null }>,
) {
  const { data, error } = await invoke('create-stream-input', { body: { disable_input_id: inputId } });
  if (error || !data || typeof data !== 'object' || (data as Record<string, unknown>).disabled !== true) {
    throw new Error('The unused broadcast input could not be disabled. Cleanup is required.');
  }
}

/** Best-effort compensation that always attempts both cleanup steps and never reports false success. */
export async function rollbackProvisionedStream({ inputId, streamId, deleteStream, disableInput }: {
  inputId: string;
  streamId?: string;
  deleteStream?: (streamId: string) => Promise<void>;
  disableInput: (inputId: string) => Promise<void>;
}) {
  const failures: string[] = [];
  if (streamId && deleteStream) {
    try { await deleteStream(streamId); } catch { failures.push('stream row'); }
  }
  try { await disableInput(inputId); } catch { failures.push('provider input'); }
  if (failures.length) throw new Error(`Setup failed; manual cleanup is required for: ${failures.join(' and ')}.`);
}

export async function invokeProvisionedInput(
  invoke: (name: string, options: { body: { meta_name: string; is_private: boolean } }) => Promise<{ data?: unknown; error?: { message?: string; context?: { json?: () => Promise<unknown> } } | null }>,
  title: string,
  isPrivate = false,
) {
  const { data, error } = await invoke('create-stream-input', { body: { meta_name: title, is_private: isPrivate } });
  if (error) {
    let message = 'Could not set up the broadcast input.';
    try {
      const payload = await error.context?.json?.() as { error?: unknown } | undefined;
      // Only fixed application setup messages may cross this error boundary.
      if (typeof payload?.error === 'string' &&
          (payload.error === 'Private Flex is unavailable until Cloudflare Stream signed playback is configured. No private input was created.' ||
           payload.error === 'Private broadcast storage is not ready. Stream creation is disabled until the approved storage rollout.' ||
           payload.error === 'Account verification is required before hosting live. Nothing was created.')) message = payload.error;
    } catch { /* Do not forward transport errors or upstream bodies. */ }
    throw new Error(message);
  }
  return parseProvisionedLiveInput(data);
}
