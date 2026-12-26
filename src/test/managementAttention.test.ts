import { describe, expect, it } from 'vitest';
import { attentionTotal, attentionForTools, type AttentionItem } from '@/lib/managementAttention';
const tool = { key: 'support', label: 'Support', about: 'Tickets', tab: 'support' };
const item = (key: string, count: number | null): AttentionItem => ({ key, count, label: key, tool });
describe('permission-aware attention counts', () => {
  it('counts one unresolved queue once despite repeated menu placements', () => { expect(attentionTotal([item('tickets',3), item('tickets',3), item('reports',2)])).toBe(5); });
  it('unknown reads never claim that all work is resolved', () => { expect(attentionTotal([item('tickets',null), item('reports',0)])).toBeNull(); expect(attentionTotal([item('tickets',0)])).toBe(0); });
  it('members see no staff counts and support sees only its permitted tools', () => {
    expect(attentionForTools([item('tickets',3)], [tool], ['user'])).toEqual([]);
    expect(attentionForTools([item('tickets',3)], [tool], ['support'])).toHaveLength(1);
    const finance = { key: 'tax', label: 'Tax', about: 'Owner finance', to: '/admin/tax', min: 'owner' as const };
    expect(attentionForTools([{ ...item('tax',2), tool: finance }], [finance], ['support'])).toEqual([]);
  });
});
