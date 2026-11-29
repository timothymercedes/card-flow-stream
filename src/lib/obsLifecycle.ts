import { parseObsStatusResponse, OBS_STATUS_TIMEOUT_MS } from './obsConnection';

export type ObsProfile = {
  user_id: string; cf_live_input_id: string | null; cf_rtmps_url: string | null;
  cf_stream_key: string | null; cf_playback_hls: string | null; cf_whip_url: string | null;
  default_title: string | null; default_category: string | null; default_tcg_tags: string[];
  default_stream_type: string; preferred_method: string;
};
export type ObsDefaults = Pick<ObsProfile, 'default_title' | 'default_category' | 'default_tcg_tags' | 'default_stream_type' | 'preferred_method'>;
export const OBS_PROFILE_COLUMNS = 'user_id,cf_live_input_id,cf_rtmps_url,cf_stream_key,cf_playback_hls,cf_whip_url,default_title,default_category,default_tcg_tags,default_stream_type,preferred_method';
export const OBS_ROTATION_BLOCKER = 'Key rotation is unavailable until same-input rotation and confirmed cleanup are verified. Your current connection is unchanged.';
export const OBS_SWITCH_BLOCKER = 'Switching an OBS input to browser cameras is unavailable until a verified publisher handoff is supported. Your OBS connection is unchanged.';
export const OBS_DEFAULTS_ERROR = 'Defaults could not be confirmed. Your last verified settings are still shown. Refresh before retrying.';

export function ownerObsProfile(viewerId: string | null | undefined, value: unknown): ObsProfile | null {
  if (!viewerId || !value || typeof value !== 'object') return null;
  const row = value as ObsProfile;
  return row.user_id === viewerId ? row : null;
}
export function obsRotationAvailable() { return false; }

export async function checkedObsDefaultsSave(ownerId: string, patch: Partial<ObsDefaults>, operations: {
  write: () => Promise<{ error?: unknown }>;
  read: () => Promise<unknown>;
}) {
  try {
    if (!ownerObsProfile(ownerId, await operations.read())) throw new Error('owner');
    const result = await operations.write();
    if (result.error) throw new Error('write');
    const row = ownerObsProfile(ownerId, await operations.read());
    if (!row || Object.entries(patch).some(([key, value]) =>
      JSON.stringify(row[key as keyof ObsDefaults]) !== JSON.stringify(value))) throw new Error('readback');
    return row;
  } catch { throw new Error(OBS_DEFAULTS_ERROR); }
}

export async function boundedObsProbe(probe: () => Promise<unknown>, isCurrent: () => boolean, timeoutMs = OBS_STATUS_TIMEOUT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([probe(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    })]);
    return isCurrent() ? result : null;
  } catch { return null; }
  finally { if (timer) clearTimeout(timer); }
}

export type ObsActivationSnapshot = {
  sellerId: string; inputId: string | null;
  browserPublishing: boolean; status: string; startedAt?: string | null;
};
/** Server-owned gate. Poll results and client flags never authorize the final write. */
export async function checkedObsActivation(ownerId: string, expectedInputId: string, operations: {
  read: () => Promise<ObsActivationSnapshot | null>;
  probe: () => Promise<unknown>;
  activate: (previousStatus: string, startedAt: string | null) => Promise<boolean>;
}) {
  const valid = (row: ObsActivationSnapshot | null) => row?.sellerId === ownerId &&
    row.inputId === expectedInputId && !row.browserPublishing &&
    ['scheduled', 'paused'].includes(row.status);
  try {
    const before = await operations.read();
    if (!valid(before)) throw new Error('owner/input');
    const status = parseObsStatusResponse(await boundedObsProbe(operations.probe, () => true), expectedInputId);
    if (status.state !== 'connected') throw new Error('not connected');
    const after = await operations.read();
    if (!valid(after) || after?.status !== before?.status || !after) throw new Error('changed');
    if (!(await operations.activate(after.status, after.startedAt ?? null))) throw new Error('write');
    return { activated: true as const };
  } catch { throw new Error('OBS activation could not be confirmed. Refresh the room and retry.'); }
}