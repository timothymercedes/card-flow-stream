import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route } from '@/routes/lovable/email/auth/webhook'

const event = (action_type: string, email: string) => ({
  version: '1', type: 'auth', run_id: `run-${action_type}`,
  data: { action_type, email, url: 'https://id-preview--11111111-2222-3333-4444-555555555555.lovable.app/auth/callback?code=test', old_email: null, new_email: action_type === 'email_change' ? email : null, site_url: null, token: '123456', new_token: null },
})

async function signature(timestamp: string, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-only'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`))
  return `sha256=${Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')}`
}

async function post(action_type = 'recovery', email = 'team@pullbidteam.org', invalidSignature = false) {
  const body = JSON.stringify(event(action_type, email))
  const timestamp = new Date().toISOString()
  const headers = {
    'content-type': 'application/json', 'x-lovable-timestamp': timestamp,
    'x-lovable-signature': invalidSignature ? 'sha256=00' : await signature(timestamp, body),
  }
  const handler = (Route.options.server as any).handlers.POST
  return handler({ request: new Request('https://test.local/lovable/email/auth/webhook', { method: 'POST', body, headers }) }) as Promise<Response>
}

// The email library asks where to store the message body before it sends; only the send itself is an email.
const sends = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url instanceof Request ? url.url : url).endsWith('/email/send'))

describe('verified auth emails honour the isolated recipient allowlist', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:8001')
    vi.stubEnv('LOVABLE_API_KEY', 'test-only')
    vi.stubEnv('TEST_EMAIL_RECIPIENTS', ' Team@PullBidTeam.org ')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'test-message' })))
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('does not render or send when webhook authentication fails', async () => {
    expect((await post('recovery', 'team@pullbidteam.org', true)).status).toBe(401)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects a verified non-allowlisted recipient of a restricted sign-in email without a send or retryable response', async () => {
    expect((await post('invite', 'stranger@members.org')).status).toBe(400)
    expect((await post('magiclink', 'stranger@members.org')).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never mails a made-up test address, even for recovery', async () => {
    expect((await post('recovery', 'stranger@example.org')).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['signup', 'recovery', 'email_change'])('sends %s to a regular member who is not on the test list (Owner rule Dec 15 2026)', async action => {
    expect((await post(action, 'member@members.org')).status).toBe(200)
    expect(sends()).toHaveLength(1)
  })

  it.each(['signup', 'recovery', 'email_change'])('sends one verified %s email to the effective allowlisted recipient', async action => {
    const response = await post(action)
    expect(response.status).toBe(200)
    expect(sends()).toHaveLength(1)
    const [, init] = sends()[0]!
    expect(JSON.parse(String(init?.body))).toMatchObject({ to: 'team@pullbidteam.org', run_id: `run-${action}`, label: action })
  })
})
