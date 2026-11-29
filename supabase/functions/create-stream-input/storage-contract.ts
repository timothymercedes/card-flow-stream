/** Zero-row projections check schema/access only; never retrieve publishing credentials. */
export async function privateWhipStorageReady(
  request: (projection: string) => Promise<{ ok: boolean }>,
): Promise<boolean> {
  try {
    const credentials = await request('live_stream_credentials?select=stream_id,cf_whip_url&limit=0');
    if (!credentials.ok) return false;
    const profiles = await request('obs_profiles?select=user_id,cf_whip_url&limit=0');
    return profiles.ok;
  } catch { return false; }
}