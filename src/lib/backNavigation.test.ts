import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { backFallback, hasPreviousAppPage, internalPath, rememberLocation, type BackLedger } from './backNavigation';
const location = (index: number, href: string, key = `entry-${index}`) => ({ href, state: { __TSR_index: index, __TSR_key: key } });

describe('universal Back history', () => {
  it('returns through actual app history, including filters and pagination', () => {
    let ledger: BackLedger = {};
    ledger = rememberLocation(ledger, location(0, '/market?search=pokemon&page=3'));
    ledger = rememberLocation(ledger, location(1, '/market/item'), true);
    expect(hasPreviousAppPage(ledger, location(1, '/market/item'))).toBe(true);
    expect(ledger['0']?.href).toBe('/market?search=pokemon&page=3');
  });
  it('survives refresh using the same entry key', () => {
    const ledger = rememberLocation(rememberLocation({}, location(0, '/feed')), location(1, '/@member'));
    expect(hasPreviousAppPage(JSON.parse(JSON.stringify(ledger)), location(1, '/@member'))).toBe(true);
  });
  it('refuses unknown external history and stale entry keys', () => {
    expect(hasPreviousAppPage({}, location(8, '/messages/person'))).toBe(false);
    const ledger = rememberLocation(rememberLocation({}, location(0, '/feed')), location(1, '/messages'));
    expect(hasPreviousAppPage(ledger, location(1, '/messages', 'different-tab'))).toBe(false);
  });
  it('discards forward entries when a new branch is pushed', () => {
    let ledger = rememberLocation(rememberLocation({}, location(0, '/feed')), location(1, '/messages'));
    ledger = rememberLocation(ledger, location(2, '/messages/person'));
    ledger = rememberLocation(ledger, location(1, '/reels', 'new-branch'), true);
    expect(ledger['2']).toBeUndefined();
    expect(ledger['1']?.href).toBe('/reels');
  });
  it('does not send members back into an authentication loop', () => {
    const ledger = rememberLocation(rememberLocation({}, location(0, '/auth?returnTo=/orders')), location(1, '/orders'));
    expect(hasPreviousAppPage(ledger, location(1, '/orders'))).toBe(false);
  });
  it('rejects external and malformed fallback URLs', () => {
    for (const href of ['https://example.com', '//example.com', '/\\example.com', '/\nexample.com']) expect(internalPath(href)).toBeNull();
  });
  it('never retains authentication callbacks or credential-bearing URLs', () => {
    expect(rememberLocation({}, location(0, '/auth/callback?code=private'))).toEqual({});
    expect(rememberLocation({}, location(0, '/?access_token=private'))).toEqual({});
    expect(internalPath('/profile#refresh_token=private')).toBeNull();
  });
  it.each([
    ['/market/item', '/market'], ['/bazaar/products/item', '/bazaar'], ['/bazaar/orders/item', '/bazaar/orders'],
    ['/messages/member', '/messages'], ['/communities/cards', '/communities'], ['/collection/missing', '/collection'],
    ['/seller/member', '/market'], ['/seller/shipping', '/store'], ['/admin/content-archive', '/admin-control'],
    ['/settings', '/profile'], ['/live/show', '/live'], ['/reels', '/feed'],
  ])('uses the section destination for direct link %s', (from, to) => expect(backFallback(from)).toBe(to));
  it('has an existing fallback for every content route, without self-loops', () => {
    const routes = readdirSync('src/routes').filter(name => name.endsWith('.tsx')).flatMap(name => {
      const source = readFileSync(`src/routes/${name}`, 'utf8');
      const path = /createFileRoute\(["']([^"']+)["']\)/.exec(source)?.[1];
      return path ? [path.replace('/@{$username}', '/@member').replace(/\$\w+/g, 'sample').replace(/\/$/, '') || '/'] : [];
    });
    const known = new Set(routes);
    for (const path of routes.filter(p => p !== '/' && !p.startsWith('/api/') && !p.startsWith('/auth/'))) {
      expect(known.has(backFallback(path)), `${path} fallback exists`).toBe(true);
      expect(backFallback(path), `${path} avoids a self-loop`).not.toBe(path);
    }
  });
});
