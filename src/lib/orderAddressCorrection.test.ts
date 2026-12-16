import { describe, expect, it } from 'vitest';
import { addressCorrectionProblem } from './orderAddressCorrection';

const order = { buyer_id: 'buyer', payment_status: 'paid', status: 'pending', tracking_number: null, label_transaction_id: null, ship_state: 'OR', ship_country: 'US' };
describe('buyer pre-fulfillment address correction', () => {
  it('allows the buyer to correct a street within Oregon without changing paid tax', () => {
    expect(addressCorrectionProblem(order, 'buyer', 'OR', 'US')).toBeNull();
  });
  it('refuses another member, an existing label, or a tax-region change', () => {
    expect(addressCorrectionProblem(order, 'other', 'OR', 'US')).toContain('Only the buyer');
    expect(addressCorrectionProblem({ ...order, tracking_number: 'TRACK' }, 'buyer', 'OR', 'US')).toContain('no longer');
    expect(addressCorrectionProblem(order, 'buyer', 'NY', 'US')).toContain('tax can be recalculated');
  });
});
