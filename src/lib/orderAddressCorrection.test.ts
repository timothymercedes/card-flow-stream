import { describe, expect, it } from 'vitest';
import { ADDRESS_CORRECTION_MESSAGES as M, addressCorrectionProblem, correctOrderAddress, countryCode, normalizeUsZip, type AddressCorrectionOrder, type CorrectionDeps, type CorrectionInput } from './orderAddressCorrection';
import { isKnownSentence } from './knownSentences';

// The shape of the reported order, with made-up details: state saved as a full name, five-digit ZIP, paid, nothing printed.
const order: AddressCorrectionOrder = {
  buyer_id: 'buyer', payment_status: 'paid', status: 'pending', tracking_number: null, label_transaction_id: null,
  ship_name: 'Sam Sample', ship_address: '1 Example St', ship_city: 'Buffalo', ship_state: 'New York', ship_zip: '14207', ship_country: 'US',
  amount: 1.8, shipping_amount: 0.8, tax_cents: 16, taxable_subtotal_cents: 180, tax_jurisdiction: 'US-NY (New York, Erie)', delivery_choice: null,
};
const input: CorrectionInput = { orderId: 'o1', name: 'Sam Sample', street: '65 Sample Sq Apt 4B', city: 'buffalo', state: 'ny', zip: '14202-4228', country: 'US' };

function world(over: Partial<CorrectionDeps> = {}, start: AddressCorrectionOrder = order) {
  const state = { order: { ...start } as AddressCorrectionOrder | null, audits: [] as unknown[], marks: new Map<string, boolean | null>(), taxAsked: [] as unknown[], validated: [] as unknown[] };
  const deps: CorrectionDeps = {
    now: () => '2027-01-01T03:00:00.000Z',
    loadOrder: async () => (state.order ? { ...state.order } : null),
    validate: async (a) => { state.validated.push(a); return { is_valid: true }; },
    quoteTax: async (p) => { state.taxAsked.push(p); return { taxCents: 16, jurisdiction: 'US-NY (New York, Erie)' }; },
    audit: async (e) => { state.audits.push(e); return true; },
    mark: async () => { const id = `m${state.marks.size + 1}`; state.marks.set(id, null); return id; },
    settleMark: async (id, saved) => { state.marks.set(id, saved); },
    // Compare-and-set, like the database update: only the address that was read, and only while nothing is printed.
    save: async (_id, buyerId, read, next) => {
      const o = state.order;
      if (!o || o.buyer_id !== buyerId || o.label_purchase_started_at || o.tracking_number || o.ship_address !== read.ship_address || o.ship_zip !== read.ship_zip) return 'changed';
      state.order = { ...o, ...next }; return 'saved';
    },
    ...over,
  };
  return { deps, state };
}
const code = (r: Awaited<ReturnType<typeof correctOrderAddress>>) => (r.ok ? 'ok' : r.code);

describe('buyer address correction on a paid order', () => {
  it('saves the reported case: "New York" on the order, "ny" typed, ZIP+4, apartment in the street', async () => {
    const { deps, state } = world();
    const r = await correctOrderAddress(deps, 'buyer', input);
    expect(r).toEqual({ ok: true, validatedAt: '2027-01-01T03:00:00.000Z', unchanged: false });
    expect(state.order).toMatchObject({ ship_address: '65 Sample Sq Apt 4B', ship_city: 'buffalo', ship_state: 'NY', ship_zip: '14202-4228', ship_country: 'US' });
    // Tax was asked again for the paid amounts at the new street, and the carrier got the two-letter state.
    expect(state.taxAsked).toEqual([{ itemCents: 100, shippingCents: 80, address: expect.objectContaining({ ship_zip: '14202-4228', ship_state: 'NY' }) }]);
    expect(state.validated[0]).toMatchObject({ ship_state: 'NY' });
    // The protected record keeps both addresses; the history mark is kept.
    expect(state.audits[0]).toMatchObject({ orderId: 'o1', buyerId: 'buyer', previous: { ship_state: 'New York', ship_zip: '14207' }, next: { ship_zip: '14202-4228' } });
    expect([...state.marks.values()]).toEqual([true]);
  });
  it('treats state names, codes, case, spacing and country spellings as equal', () => {
    for (const s of ['NY', 'ny', 'New York', ' new   york ']) expect(addressCorrectionProblem(order, 'buyer', s, 'usa')).toBeNull();
    expect(addressCorrectionProblem({ ...order, ship_state: 'NY', ship_country: 'United States' }, 'buyer', 'New York', 'US')).toBeNull();
    expect(countryCode('U.S.A.')).toBe('US');
    expect([normalizeUsZip('14202'), normalizeUsZip('14202-4228'), normalizeUsZip('142024228'), normalizeUsZip('14202 4228'), normalizeUsZip('1420'), normalizeUsZip('14202-42')]).toEqual(['14202', '14202-4228', '14202-4228', '14202-4228', null, null]);
  });
  it('refuses a ZIP or state it cannot read, before asking the carrier', async () => {
    const { deps, state } = world();
    expect(code(await correctOrderAddress(deps, 'buyer', { ...input, zip: '1420' }))).toBe('zip');
    expect(code(await correctOrderAddress(deps, 'buyer', { ...input, state: 'Newyork' }))).toBe('state');
    expect(state.validated).toEqual([]);
  });
  it('refuses an address the carrier cannot verify, or cannot check right now, and saves nothing', async () => {
    for (const [validate, want] of [[async () => ({ is_valid: false }), 'carrier_invalid'], [async () => null, 'carrier_unavailable'], [async () => { throw new Error('down'); }, 'carrier_unavailable']] as const) {
      const { deps, state } = world({ validate });
      expect(code(await correctOrderAddress(deps, 'buyer', input))).toBe(want);
      expect(state.order?.ship_zip).toBe('14207'); expect(state.audits).toEqual([]);
    }
  });
  it('refuses another state or country, and a same-state address where the tax differs, without charging or saving', async () => {
    expect(code(await correctOrderAddress(world().deps, 'buyer', { ...input, state: 'PA', zip: '16501' }))).toBe('region');
    expect(code(await correctOrderAddress(world().deps, 'buyer', { ...input, country: 'CA' }))).toBe('region');
    for (const [quoteTax, want] of [
      [async () => ({ taxCents: 15, jurisdiction: 'US-NY (New York, Monroe)' }), 'tax_different'],
      [async () => ({ taxCents: 16, jurisdiction: 'US-NY (New York, Monroe)' }), 'tax_different'],
      [async () => { throw new Error('no answer'); }, 'tax_unavailable'],
    ] as const) {
      const { deps, state } = world({ quoteTax });
      expect(code(await correctOrderAddress(deps, 'buyer', input))).toBe(want);
      expect(state.order?.ship_zip).toBe('14207'); expect(state.audits).toEqual([]);
    }
  });
  it('refuses a new ZIP when the buyer paid for a delivery service priced for the old one', async () => {
    const paid = { ...order, delivery_choice: { carrier: 'USPS', service: 'Priority' } };
    expect(code(await correctOrderAddress(world({}, paid).deps, 'buyer', input))).toBe('shipping_different');
    expect(code(await correctOrderAddress(world({}, paid).deps, 'buyer', { ...input, zip: '14207-1234' }))).toBe('ok');
  });
  it('refuses once a label exists or its purchase has started', async () => {
    for (const lock of [{ tracking_number: 'T1' }, { label_purchase_started_at: '2027-01-01T02:59:00Z' }, { label_url: 'x' }, { envelope_mailed_at: '2027-01-01' }, { shipped_at: '2027-01-01' }, { status: 'shipped' }, { payment_status: 'refunded' }]) {
      const { deps, state } = world({}, { ...order, ...lock });
      expect(code(await correctOrderAddress(deps, 'buyer', input))).toBe('locked');
      expect(state.validated).toEqual([]);
    }
  });
  it('loses cleanly to a label purchase that starts while the buyer is saving', async () => {
    const w = world();
    // The seller claims the order after the buyer's checks and before the save.
    w.deps.audit = async () => { w.state.order = { ...w.state.order!, label_purchase_started_at: '2027-01-01T03:00:00Z' }; return true; };
    expect(code(await correctOrderAddress(w.deps, 'buyer', input))).toBe('locked');
    expect(w.state.order?.ship_zip).toBe('14207');
    expect([...w.state.marks.values()]).toEqual([false]);
  });
  it('never overwrites a second correction saved meanwhile', async () => {
    const w = world();
    w.deps.audit = async () => { w.state.order = { ...w.state.order!, ship_address: '9 Other Rd', ship_zip: '14203' }; return true; };
    expect(code(await correctOrderAddress(w.deps, 'buyer', input))).toBe('concurrent');
    expect(w.state.order?.ship_address).toBe('9 Other Rd');
  });
  it('answers another member exactly like a missing order', async () => {
    const { deps, state } = world();
    expect(await correctOrderAddress(deps, 'someone-else', input)).toEqual({ ok: false, code: 'not_found', message: M.not_found });
    expect(await correctOrderAddress(world({ loadOrder: async () => null }).deps, 'buyer', input)).toEqual({ ok: false, code: 'not_found', message: M.not_found });
    expect(state.validated).toEqual([]); expect(state.order?.ship_zip).toBe('14207');
  });
  it('saves nothing when the protected record or the history mark cannot be written', async () => {
    for (const over of [{ audit: async () => false }, { mark: async () => null }] as Partial<CorrectionDeps>[]) {
      const { deps, state } = world(over);
      expect(code(await correctOrderAddress(deps, 'buyer', input))).toBe('save_failed');
      expect(state.order?.ship_zip).toBe('14207');
    }
  });
  it('does nothing when the address is already the one entered', async () => {
    const { deps, state } = world();
    expect(await correctOrderAddress(deps, 'buyer', { ...input, street: '1 example st.', city: 'BUFFALO', zip: '14207', state: 'New York' })).toEqual({ ok: true, validatedAt: null, unchanged: true });
    expect(state.validated).toEqual([]); expect(state.audits).toEqual([]);
  });
  it('has wording in every language for every refusal, so the buyer never sees a general failure instead', () => {
    for (const sentence of Object.values(M)) expect(isKnownSentence(sentence), sentence).toBe(true);
  });
});
