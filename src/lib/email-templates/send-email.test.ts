import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmailAPIError } from '@lovable.dev/email-js'
import { sendTemplateEmail } from './send-email'

const { send } = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@lovable.dev/email-js', async importOriginal => ({
  ...await importOriginal<typeof import('@lovable.dev/email-js')>(),
  sendLovableEmail: send,
}))

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:8001')
  vi.stubEnv('TEAM_TEST_ENVIRONMENT', 'true')
  vi.stubEnv('TEST_EMAIL_RECIPIENTS', 'collector@example.org')
})
afterEach(() => { vi.unstubAllEnvs(); send.mockReset() })

describe('managed order recap sender', () => {
  it('preserves template data and per-buyer daily retry key', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only')
    send.mockResolvedValue({})
    const result = await sendTemplateEmail('daily-orders-digest', 'collector@example.org', {
      idempotencyKey: 'daily-digest-buyer-2026-11-12',
      templateData: { dateLabel: 'November 12', orders: [{ orderNumber: 'PB-123', title: 'Collected card', amount: '$12.34', status: 'Paid' }] },
    })
    expect(result).toEqual({ sent: true })
    expect(send.mock.calls[0][0]).toMatchObject({
      to: 'collector@example.org', purpose: 'transactional', label: 'daily-orders-digest',
      idempotency_key: 'daily-digest-buyer-2026-11-12',
      subject: 'Your PullBid Live orders from November 12',
    })
    expect(send.mock.calls[0][0].text).toContain('Collected card')
    expect(send.mock.calls[0][0].text).toContain('$12.34')
  })
  it('does not retry a suppressed recipient', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only')
    send.mockRejectedValue(new EmailAPIError(403, 'suppressed', null, 'recipient_suppressed'))
    expect(await sendTemplateEmail('daily-orders-digest', 'collector@example.org')).toEqual({ sent: false, reason: 'recipient_suppressed' })
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('propagates failures rather than reporting sent', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only')
    send.mockRejectedValue(new EmailAPIError(500, 'provider failed', null))
    await expect(sendTemplateEmail('daily-orders-digest', 'collector@example.org')).rejects.toThrow('provider failed')
  })
})
describe('test copies never email made-up addresses', () => {
  it('skips, without attempting, every recipient the Owner has not listed', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only'); vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:8001')
    expect(await sendTemplateEmail('welcome', 'jr-buyer@example.com', { templateData: { username: 'jr' } })).toEqual({ sent: false, reason: 'test_backend_recipient_not_authorized' })
    expect(send).not.toHaveBeenCalled()
  })
  it('sends to a listed test recipient only', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only'); vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:8001'); vi.stubEnv('TEST_EMAIL_RECIPIENTS', 'qa@pullbidlive.com, Second@Example.org')
    send.mockResolvedValue({})
    expect(await sendTemplateEmail('welcome', 'second@example.org', { templateData: { username: 'jr' } })).toEqual({ sent: true })
    expect(await sendTemplateEmail('welcome', 'other@example.org', { templateData: { username: 'jr' } })).toMatchObject({ sent: false })
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('fails closed for an empty allowlist, near matches and header-injection inputs', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-only'); vi.stubEnv('TEST_EMAIL_RECIPIENTS', '')
    for (const recipient of ['collector@example.org', 'collector@example.org.evil.test', 'collector@example.org\nBcc: stranger@example.org']) {
      expect(await sendTemplateEmail('welcome', recipient, { templateData: { username: 'jr' } })).toEqual({ sent: false, reason: 'test_backend_recipient_not_authorized' })
    }
    expect(send).not.toHaveBeenCalled()
  })
})

describe('every app email renders with a subject, a body and no leftover placeholders', () => {
  const samples: Record<string, Record<string, unknown>> = {
    welcome: { username: 'collector' },
    'order-receipt': { username: 'collector', division: 'Marketplace', total: '$43.48', ordersPath: '/orders', lines: [{ orderNumber: 'PB-001', title: 'Charizard holo', amount: '$43.48', parts: [{ label: 'Item', amount: '$35.00' }, { label: 'Shipping', amount: '$6.81' }, { label: 'Sales tax', amount: '$1.67' }] }] },
    'daily-orders-digest': { dateLabel: 'December 12', orders: [{ orderNumber: 'PB-1', title: 'Card', amount: '$1.00', status: 'Paid' }] },
    'activity-notice': { headline: 'Someone replied to you', detail: 'Open PullBid Live to see it and reply.', path: '/notifications' },
  }
  it('renders each registered app template', async () => {
    const { TEMPLATES } = await import('./registry')
    vi.stubEnv('LOVABLE_API_KEY', 'test-only'); send.mockResolvedValue({})
    const names = Object.keys(TEMPLATES)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      await sendTemplateEmail(name, 'collector@example.org', { templateData: samples[name] ?? {} })
      const sent = send.mock.calls.at(-1)![0]
      expect(sent.subject, name).toBeTruthy()
      expect(String(sent.text).length, name).toBeGreaterThan(40)
      expect(String(sent.html), name).not.toMatch(/undefined|\[object Object\]|NaN/)
    }
  })
})
