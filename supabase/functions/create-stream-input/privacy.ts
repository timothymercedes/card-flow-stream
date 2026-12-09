// Verified project hosts on 2026-11-29. Exact hosts only: no wildcard preview/customer hosts.
// Cloudflare rejects an entry that names a protocol (checked against the provider Dec 9 2026), so these are bare hostnames.
export const PRIVATE_FLEX_ALLOWED_ORIGINS = [
  'pullbidlive.com',
  'www.pullbidlive.com',
  'card-flow-stream.lovable.app',
  'id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app',
] as const;

export const PRIVATE_FLEX_SIGNING_SETUP_ERROR = 'Private Flex is unavailable until Cloudflare Stream signed playback is configured. No private input was created.';

export function liveInputRecording(isPrivate: boolean, signingConfigured: boolean) {
  if (isPrivate && !signingConfigured) throw new Error(PRIVATE_FLEX_SIGNING_SETUP_ERROR);
  return {
    mode: 'automatic',
    requireSignedURLs: isPrivate,
    ...(isPrivate ? { allowedOrigins: [...PRIVATE_FLEX_ALLOWED_ORIGINS] } : {}),
  };
}

export function confirmedPrivateRecording(result: any) {
  const origins = result?.recording?.allowedOrigins;
  return result?.recording?.requireSignedURLs === true && Array.isArray(origins)
    && origins.length === PRIVATE_FLEX_ALLOWED_ORIGINS.length
    && PRIVATE_FLEX_ALLOWED_ORIGINS.every(origin => origins.includes(origin));
}
