import { describe, expect, it, vi } from 'vitest';
import { currentPrivateParticipant, publicBattleRounds, requireVisibleCollector, visibleAchievements, visibleArenaProfile, PUBLIC_COMPANION_FIELDS, type ReadClient } from './read-boundaries.review';
import { buyerAcceptCounter, chargeAuctionWinner, retryAuctionCharge, sellerAcceptOffer, settleSignedNotification, quotePromotionBudget, type Gateway, type GatewayIntent, type PaymentStore, type PendingPurchase, type PurchaseKind } from './payment-boundaries.review';

function reads(rows: Record<string, any>, unblocked = true, failedTable = ''): ReadClient {
  return { rpc: vi.fn(async () => ({ data: unblocked, error: null })), from: vi.fn(table => {
    const q: any = { select: vi.fn(() => q), eq: vi.fn(() => q), order: () => q, limit: () => q, maybeSingle: async () => ({ data: rows[table] ?? null, error: table === failedTable ? 'unavailable' : null }), then: (resolve: any) => resolve({ data: rows[table] ?? [], error: table === failedTable ? 'unavailable' : null }) };
    return q;
  }) };
}
describe('selected read findings', () => {
  it('secret achievements use caller visibility, not privileged reads', async () => {
    const caller = reads({ achievements: [{ id: 'public-achievement' }] });
    expect(await visibleAchievements(caller)).toEqual([{ id: 'public-achievement' }]);
    expect(caller.from).toHaveBeenCalledWith('achievements');
    await expect(visibleAchievements(reads({}, true, 'achievements'))).rejects.toThrow('unavailable');
  });
  it('blocked collector access stops before profile, badges or companion reads', async () => {
    const caller = reads({}, false); const service = reads({});
    await expect(visibleArenaProfile(caller, service, 'blocked')).rejects.toThrow('unavailable');
    expect(caller.from).not.toHaveBeenCalled(); expect(service.from).not.toHaveBeenCalled();
  });
  it('block visibility fails closed on lookup errors', async () => {
    const caller = reads({}); caller.rpc = async () => ({ data: true, error: 'unavailable' });
    await expect(requireVisibleCollector(caller, 'owner')).rejects.toThrow('unavailable');
  });
  it('profile uses only public companion fields and caller-scoped badge reads', async () => {
    const caller = reads({ profiles: { id: 'other' }, arena_badges: [{ badge_key: 'first_win' }] });
    const service = reads({ arena_companions: [{ id: 'companion' }] });
    const result = await visibleArenaProfile(caller, service, 'other');
    expect(result.badges).toEqual([{ badge_key: 'first_win' }]);
    expect(caller.from).toHaveBeenCalledWith('arena_badges');
    expect(service.from).not.toHaveBeenCalledWith('arena_badges');
    for (const secret of ['attack', 'defense', 'speed', 'xp', 'hidden_traits', 'level']) expect(PUBLIC_COMPANION_FIELDS.split(',')).not.toContain(secret);
  });
  it('new results and old replays reveal outcomes, never private power', () => {
    const old = [{ round: 1, mine: 439, theirs: 783, winner: 'theirs' as const }];
    expect(publicBattleRounds(old)).toEqual([{ round: 1, mine: 0, theirs: 1, winner: 'theirs' }]);
    expect(publicBattleRounds(old, true)).toEqual([{ round: 1, mine: 1, theirs: 0, winner: 'mine' }]);
    expect(old[0]?.theirs).toBe(783);
  });
  it('stale membership cannot authorize withdrawn private-show access', async () => {
    expect(await currentPrivateParticipant(reads({ stream_collab_participants: { id: 'stale' } }), 'stream', 'former', 'host')).toBe(false);
  });
  it.each(['stream_collab_invites', 'stream_collab_join_requests'])('accepted %s plus membership authorizes playback', async table => {
    expect(await currentPrivateParticipant(reads({ stream_collab_participants: { id: 'member' }, [table]: [{ id: 'accepted' }] }), 'stream', 'member', 'host')).toBe(true);
  });
  it('accepted source without participant does not authorize playback', async () => {
    expect(await currentPrivateParticipant(reads({ stream_collab_invites: [{ id: 'accepted' }] }), 'stream', 'member', 'host')).toBe(false);
  });
  it('private-show source read errors fail closed', async () => {
    await expect(currentPrivateParticipant(reads({ stream_collab_participants: { id: 'member' } }, true, 'stream_collab_invites'), 'stream', 'member', 'host')).rejects.toThrow('unavailable');
  });
});

function payments(kind: PurchaseKind = 'auction', state: PendingPurchase['state'] = 'pending') {
  const pending: PendingPurchase = { id: 'purchase', kind, buyerId: 'buyer', sellerId: 'seller', amountCents: 2500, currency: 'usd', environment: 'test', state, intentId: null };
  let intent: GatewayIntent = { id: 'pi_test', amount: 2500, currency: 'usd', livemode: false, status: 'succeeded', metadata: { purchase_id: 'purchase', buyer_id: 'buyer', seller_id: 'seller', kind, environment: 'test' } };
  const store: PaymentStore = { reserve: vi.fn(async () => pending), bind: vi.fn(async (_id, pi) => { pending.intentId = pi.id; }), settleVerified: vi.fn(async () => { pending.state = 'paid'; return { duplicate: false }; }) };
  const gateway: Gateway = { environment: 'test', create: vi.fn(async () => intent), verify: vi.fn(async () => ({ id: 'evt_test', type: 'payment_intent.succeeded', livemode: false, intent })) };
  return { pending, store, gateway, poison: (patch: Partial<GatewayIntent>) => { intent = { ...intent, ...patch }; } };
}
describe('selected payment findings, isolated contracts only', () => {
  it.each(['seller_offer', 'buyer_counter', 'auction'] as const)('%s synchronous success leaves purchase unpaid and unsold', async kind => {
    const f = payments(kind); const caller = kind === 'seller_offer' ? 'seller' : 'buyer';
    const entry = kind === 'seller_offer' ? sellerAcceptOffer : kind === 'buyer_counter' ? buyerAcceptCounter : chargeAuctionWinner;
    expect(await entry('reference', caller, f.store, f.gateway)).toMatchObject({ status: 'processing' });
    expect(f.pending.state).toBe('pending'); expect(f.store.settleVerified).not.toHaveBeenCalled();
    expect(f.gateway.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 2500, idempotencyKey: `review:${kind}:purchase` }));
  });
  it('auction retry uses the same pending-only contract', async () => {
    const f = payments(); await retryAuctionCharge('ref', 'buyer', f.store, f.gateway);
    expect(f.pending.state).toBe('pending'); expect(f.store.settleVerified).not.toHaveBeenCalled();
  });
  it.each(['paid', 'refunded', 'closed'] as const)('leaves %s records untouched', async state => {
    const f = payments('auction', state);
    await expect(chargeAuctionWinner('ref', 'buyer', f.store, f.gateway)).rejects.toThrow('unchanged');
    expect(f.gateway.create).not.toHaveBeenCalled(); expect(f.store.bind).not.toHaveBeenCalled(); expect(f.pending.state).toBe(state);
  });
  it('refuses live operations before reservations or provider calls', async () => {
    const f = payments(); f.gateway.environment = 'live';
    await expect(chargeAuctionWinner('ref', 'buyer', f.store, f.gateway)).rejects.toThrow('disabled');
    expect(f.store.reserve).not.toHaveBeenCalled(); expect(f.gateway.create).not.toHaveBeenCalled();
  });
  it('rejects wrong parties before provider calls', async () => {
    const f = payments(); await expect(chargeAuctionWinner('ref', 'other', f.store, f.gateway)).rejects.toThrow('Not your');
    expect(f.gateway.create).not.toHaveBeenCalled();
  });
  it.each([{ amount: 1 }, { livemode: true }, { currency: 'eur' }, { metadata: { purchase_id: 'other' } }])('rejects mismatched provider response %j', async patch => {
    const f = payments(); f.poison(patch);
    await expect(chargeAuctionWinner('ref', 'buyer', f.store, f.gateway)).rejects.toThrow('mismatch');
    expect(f.store.bind).not.toHaveBeenCalled(); expect(f.pending.state).toBe('pending');
  });
  it('only a verified signed test notification reaches atomic settlement', async () => {
    const f = payments(); await settleSignedNotification('raw signed body', 'test signature', f.gateway, f.store);
    expect(f.gateway.verify).toHaveBeenCalledWith('raw signed body', 'test signature');
    expect(f.store.settleVerified).toHaveBeenCalledOnce();
  });
  it('missing and invalid signatures never settle', async () => {
    const f = payments(); await expect(settleSignedNotification('{}', '', f.gateway, f.store)).rejects.toThrow('signature');
    f.gateway.verify = vi.fn(async () => { throw new Error('invalid signature'); });
    await expect(settleSignedNotification('{}', 'invalid', f.gateway, f.store)).rejects.toThrow('invalid signature');
    expect(f.store.settleVerified).not.toHaveBeenCalled();
  });
  it('live signed notifications cannot settle test purchases', async () => {
    const f = payments(); f.poison({ livemode: true });
    await expect(settleSignedNotification('{}', 'signature', f.gateway, f.store)).rejects.toThrow('Production');
    expect(f.store.settleVerified).not.toHaveBeenCalled();
  });
  it.each([[100, 300], [500, 900], [1000, 1500], [250, 525]])('server derives promotion duration for %i cents', (cents, duration) => {
    expect(quotePromotionBudget(cents, 1)).toEqual({ amountCents: cents, durationSeconds: duration });
  });
  it('promotion budgets respect the authoritative host minimum', () => {
    expect(() => quotePromotionBudget(500, 10)).toThrow('host minimum');
    expect(quotePromotionBudget(1000, 10).amountCents).toBe(1000);
  });
  it.each([0, 99, 50001, 100.5, NaN, Infinity])('rejects invalid promotion budget %s', amount => {
    expect(() => quotePromotionBudget(amount, 1)).toThrow();
  });
});