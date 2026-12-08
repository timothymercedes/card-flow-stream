import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: vi.fn() } }));
import { requestBreakSpin, type BreakStep } from './breakWheel';

describe('protected Break Wheel requests', () => {
  it('sends the same request identity on retry and never a caller-selected winner', async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const step: BreakStep = async <T>(name: string, args: Record<string, unknown>) => {
      calls.push({ name, args }); return { data: null as T | null, error: null };
    };
    await requestBreakSpin('show-1', 'request-1', step);
    await requestBreakSpin('show-1', 'request-1', step);
    expect(calls).toEqual([
      { name: 'spin_break_wheel', args: { _stream_id: 'show-1', _request_id: 'request-1' } },
      { name: 'spin_break_wheel', args: { _stream_id: 'show-1', _request_id: 'request-1' } },
    ]);
  });
  it('does not bypass a missing protected step with a browser result', async () => {
    const calls: string[] = [];
    const step: BreakStep = async <T>(name: string) => {
      calls.push(name); return { data: null as T | null, error: { code: 'PGRST202' } };
    };
    const result = await requestBreakSpin('show-1', 'request-1', step);
    expect(result.error?.code).toBe('PGRST202');
    expect(calls).toEqual(['spin_break_wheel']);
  });
  it('does not bypass an authorization refusal', async () => {
    const calls: string[] = [];
    const step: BreakStep = async <T>(name: string) => {
      calls.push(name); return { data: null as T | null, error: { code: '42501' } };
    };
    const result = await requestBreakSpin('show-1', 'request-1', step);
    expect(result.error?.code).toBe('42501');
    expect(calls).toEqual(['spin_break_wheel']);
  });
});
