/** Local navigation metadata only: no account data, tokens or external URLs. */
export const BACK_HISTORY_KEY = 'pullbid-navigation-v1';
export const NATIVE_BACK_EVENT = 'pullbid:native-back';
export type BackEntry = { key: string; href: string };
export type BackLedger = Record<string, BackEntry>;
export type BackLocation = { href: string; state: { __TSR_index: number; __TSR_key?: string; key?: string } };

export function internalPath(href: string): string | null {
  if (!href.startsWith('/') || href.startsWith('//') || /[\\\u0000-\u0020]/.test(href) ||
      /[?&#](?:access_token|refresh_token|id_token|password|token)=/i.test(href)) return null;
  return href;
}
export function isReturnable(href: string): boolean {
  const path = href.split(/[?#]/)[0] ?? '/';
  return !!internalPath(href) && !/^\/(auth|reset-password|onboarding|admin-login|api)(\/|$)/.test(path);
}
export function rememberLocation(ledger: BackLedger, location: BackLocation, pushed = false): BackLedger {
  const index = location.state.__TSR_index;
  const key = location.state.__TSR_key ?? location.state.key;
  if (!Number.isInteger(index) || !key || !isReturnable(location.href)) return ledger;
  const next = { ...ledger };
  for (const entry of Object.keys(next)) {
    const i = Number(entry);
    if ((pushed && i >= index) || i < index - 100) delete next[entry];
  }
  next[String(index)] = { key, href: location.href };
  return next;
}
export function hasPreviousAppPage(ledger: BackLedger, location: BackLocation): boolean {
  const index = location.state.__TSR_index;
  const current = ledger[String(index)];
  const previous = ledger[String(index - 1)];
  const key = location.state.__TSR_key ?? location.state.key;
  return !!current && !!previous && current.key === key && current.href === location.href &&
    previous.href !== location.href && isReturnable(previous.href);
}
export function backFallback(href: string): string {
  const path = (href.split(/[?#]/)[0] ?? '/').replace(/\/$/, '') || '/';
  if (path.startsWith('/admin/')) {
    if (path.startsWith('/admin/identity/')) return '/admin/identity-audit';
    return '/admin-control';
  }
  if (path === '/admin' || path === '/admin-control') return '/profile';
  if (path.startsWith('/bazaar/orders/')) return '/bazaar/orders';
  if (path.startsWith('/bazaar/')) return '/bazaar';
  if (path.startsWith('/market/') || path.startsWith('/marketplace/')) return '/market';
  if (path.startsWith('/shop/')) return '/shop';
  if (path.startsWith('/messages/')) return '/messages';
  if (path.startsWith('/communities/')) return '/communities';
  if (path.startsWith('/collection/')) return '/collection';
  if (path.startsWith('/trades/')) return '/trades';
  if (path.startsWith('/vault/')) return '/vault';
  if (path.startsWith('/live/') || path === '/upcoming' || path === '/showoff' || path === '/obs-hub') return '/live';
  if (path.startsWith('/seller/') && !['/seller/insights','/seller/insurance','/seller/shipping','/seller/shipping-analytics'].includes(path)) return '/market';
  if (path.startsWith('/seller/') || path.startsWith('/sell/') || ['/sell','/my-listings','/payouts'].includes(path)) return '/store';
  if (path.startsWith('/checkout/')) return '/orders';
  if (path.startsWith('/support/') || path.startsWith('/tutorials/') || path.startsWith('/legal/')) return '/support';
  if (path.startsWith('/settings') || path.startsWith('/preview/')) return '/profile';
  if (path.startsWith('/reels/')) return '/reels';
  if (path.startsWith('/@') || ['/stories','/reels','/communities','/messages'].includes(path)) return '/feed';
  if (['/orders','/disputes','/appeals','/store','/support','/tutorials'].includes(path)) return '/profile';
  if (['/vault','/wishlist','/collection','/quests','/arena','/rewards','/bookmarks','/favorites','/saved-searches'].includes(path)) return '/discover';
  if (path === '/cart') return '/market';
  return '/';
}
