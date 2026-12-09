import { describe, expect, it } from 'vitest';
import { tradeItemAttributes } from './tradeItemPresentation';
describe('multi-category trade details', () => {
  it('never imposes card attributes on electronics', () => {
    expect(tradeItemAttributes('Electronics', { brand: 'Sony', model: 'WH-1000XM5', tcg_set: 'Wrong', purchase_price: 200 }, 'Used')).toEqual([{ label: 'Condition', value: 'Used' }, { label: 'Brand', value: 'Sony' }, { label: 'Model', value: 'WH-1000XM5' }]);
  });
  it('shows set and number for trading cards without financial values', () => {
    expect(tradeItemAttributes('Trading Cards', { tcg_set: 'Base Set', tcg_number: '4', estimated_value: 100 }, 'Good')).toEqual([{ label: 'Condition', value: 'Good' }, { label: 'Set', value: 'Base Set' }, { label: 'Card number', value: '4' }]);
  });
  it('uses apparel sizes instead of grading fields', () => {
    expect(tradeItemAttributes('Fashion', { size: 'XL', grade: '10' }, null)).toEqual([{ label: 'Size', value: 'XL' }]);
  });
});