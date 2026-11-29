import { isApprovedPublicStore } from './storeSharing';

/** A logo is public only for an approved public storefront; nothing else leaves the server. */
export function publicStoreLogo(profile: unknown): string | null {
  if (!isApprovedPublicStore(profile)) return null;
  const logo = (profile as Record<string, unknown>)['store_logo_url'];
  return typeof logo === 'string' && /^https:\/\//.test(logo) ? logo : null;
}
