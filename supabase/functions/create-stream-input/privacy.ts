// Verified project hosts on 2026-11-29. Exact origins only: no wildcard preview/customer hosts.
export const PRIVATE_FLEX_ALLOWED_ORIGINS = [
  'https://pullbidlive.com',
  'https://www.pullbidlive.com',
  'https://card-flow-stream.lovable.app',
  'https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app',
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
