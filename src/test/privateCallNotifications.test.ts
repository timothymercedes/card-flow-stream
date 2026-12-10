import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type Notice = { data: { callId?: string; expiresAt?: string }; close(): void };
type Event = { data: unknown; waitUntil(promise: Promise<unknown>): void; notification?: Notice };
function worker(notices: Notice[] = []) {
  const handlers = new Map<string, (event: Event) => void>();
  const shown: unknown[] = [], pending: Promise<unknown>[] = [];
  const now = Date.parse('2026-12-10T05:00:00Z');
  class FixedDate extends Date { static override now() { return now; } }
  runInNewContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    Date: FixedDate,
    self: {
      addEventListener: (name: string, handler: (event: Event) => void) => handlers.set(name, handler),
      registration: { showNotification: async (_title: unknown, options: unknown) => { shown.push(options); }, getNotifications: async () => notices },
    },
  });
  async function fire(name: string, data: unknown) {
    const handler = handlers.get(name);
    if (!handler) throw new Error('Missing worker handler');
    handler({ data, waitUntil: promise => { pending.push(promise); } });
    await Promise.all(pending);
  }
  return { fire, shown };
}

describe('private call web notifications', () => {
  it('refuses a push after the 45-second ring window expires', async () => {
    const { fire, shown } = worker();
    await fire('push', { json: () => ({ callId: 'call-1', expiresAt: '2026-12-10T04:59:59Z' }) });
    expect(shown).toEqual([]);
  });
  it('refuses a call push without a valid server expiry', async () => {
    const { fire, shown } = worker();
    await fire('push', { json: () => ({ callId: 'call-1', expiresAt: 'invalid' }) });
    await fire('push', { json: () => ({ callId: 'call-1' }) });
    expect(shown).toEqual([]);
  });
  it('delivers a still-current call push', async () => {
    const { fire, shown } = worker();
    await fire('push', { json: () => ({ callId: 'call-1', expiresAt: '2026-12-10T05:00:45Z' }) });
    expect(shown).toHaveLength(1);
  });
  it('closes answered, cancelled and expired calls without closing other alerts', async () => {
    const closed: string[] = [];
    const notice = (id: string, expiresAt: string): Notice => ({ data: { callId: id, expiresAt }, close: () => { closed.push(id); } });
    const { fire } = worker([
      notice('answered', '2026-12-10T05:00:45Z'),
      notice('expired', '2026-12-10T04:59:59Z'),
      notice('current', '2026-12-10T05:00:45Z'),
      { data: {}, close: () => { closed.push('ordinary'); } },
    ]);
    await fire('message', { type: 'private-call-notifications', callIds: ['expired', 'current'] });
    expect(closed).toEqual(['answered', 'expired']);
  });
});