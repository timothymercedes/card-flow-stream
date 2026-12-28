// Who may be given a broadcast input. The Flex page shows the same rule, but a page check alone
// can be skipped, so the server decides again here before anything is created at the provider.
export type HostProfile = { live_verified?: boolean | null; verification_status?: string | null; seller_status?: string | null };

/** Verified members may host Flex Live; approved sellers may host sale shows. Anything unknown is refused. */
export function hostMayProvision(profile: HostProfile | null | undefined): boolean {
  if (!profile) return false;
  if (profile.live_verified === true) return true;
  if (profile.verification_status === 'approved' || profile.verification_status === 'verified') return true;
  return profile.seller_status === 'approved';
}

/** Reads only the caller's three eligibility fields. A failed or empty read refuses. */
export async function callerMayProvision(
  userId: string,
  request: (projection: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>,
): Promise<boolean> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
    const response = await request(`profiles?select=live_verified,verification_status,seller_status&id=eq.${userId}&limit=1`);
    if (!response.ok) return false;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length === 1 && hostMayProvision(rows[0] as HostProfile);
  } catch { return false; }
}

export const HOST_VERIFICATION_REQUIRED = 'Account verification is required before hosting live. Nothing was created.';
