export const OPEN_STREAM_STATUSES = ['live', 'paused'] as const;

/** Immediate camera rooms remain scheduled/inactive until the first confirmed peer connection. */
export function connectingStreamFields() {
  return { status: 'scheduled', is_active: false, started_at: null };
}

export function ingestConnectedFields(startedAt: string) {
  return { status: 'live', is_active: true, started_at: startedAt };
}

export function canAutoPublishBrowser(status: string, owner: boolean, hasPrivateWhip: boolean) {
  return owner && hasPrivateWhip && (status === 'scheduled' || status === 'live');
}

export function isPublicLive(status: string, active: boolean, isPrivate: boolean, isDemo: boolean) {
  return status === 'live' && active && !isPrivate && !isDemo;
}

export function isFlexMode(mode: string | null | undefined) {
  return mode === 'show_off';
}

export function canRunAuction(stream: { mode?: string | null } | null | undefined, isSeller: boolean) {
  return isSeller && !isFlexMode(stream?.mode);
}

export function shouldFinalizeAuction(mode: string | null | undefined, endsAt: string | null | undefined) {
  return !isFlexMode(mode) && !!endsAt;
}
