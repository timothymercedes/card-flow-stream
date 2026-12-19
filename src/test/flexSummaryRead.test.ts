import { describe, expect, it, vi } from 'vitest';
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const chain = { middleware: () => chain, inputValidator: () => chain, handler: (handler: unknown) => handler };
  return chain;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
import { getFlexSummary } from '@/lib/flexSummary.functions';

describe('Flex summary saved-record reads', () => {
  it('reads received Shout Outs, keeps paid tip earnings, and never uses current guests as history', async () => {
    const tables: string[] = [];
    const db = { from: (table: string) => {
      tables.push(table);
      let paidOnly = false;
      const query = {
        select: () => query, eq: () => query, gte: () => query, lte: () => query, is: () => query,
        in: () => { paidOnly = true; return query; }, limit: () => query,
        maybeSingle: async () => ({ data: { id: 'stream', seller_id: 'host', mode: 'show_off', title: 'Flex', status: 'ended', started_at: null, ended_at: null, created_at: '2026-12-19T00:00:00Z' }, error: null }),
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({
          data: table === 'stream_tips' ? [{ status: 'paid', streamer_payout: 4.5 }] : [],
          count: table === 'stream_shoutouts' ? (paidOnly ? 0 : 3) : table === 'stream_tips' ? 1 : 0,
          error: null,
        })),
      };
      return query;
    } };
    // The declaration is replaced by its handler above; exercise the complete read-to-summary path.
    const handler = getFlexSummary as unknown as (input: unknown) => Promise<{ guests: number | null; shoutOutCount: number | null; shoutOutEarningsCents: number | null }>;
    const result = await handler({ data: { streamId: 'stream' }, context: { supabase: db, userId: 'host' } });
    expect(result.shoutOutCount).toBe(4);
    expect(result.shoutOutEarningsCents).toBe(450);
    expect(result.guests).toBeNull();
    expect(tables).not.toContain('stream_collab_participants');
  });
});
