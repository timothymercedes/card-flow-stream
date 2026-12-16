import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { normalizeAuthIdentifier, validateResetRedirect } from './authFlow';

const credentials = z.object({ identifier: z.string().trim().min(3).max(254), password: z.string().min(1).max(1024), captchaToken: z.string().max(4096).optional() }).strict();
const resetInput = z.object({ identifier: z.string().trim().min(3).max(254), redirectTo: z.string().url().max(1000), captchaToken: z.string().max(4096).optional() }).strict();

function authClient() {
  const url = process.env['SUPABASE_URL']!, key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storage: undefined }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers); headers.set('apikey', key);
    if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
    return fetch(input, { ...init, headers });
  } } });
}

/** Resolve a username only inside the trusted handler. Neither the email nor account existence crosses the boundary. */
async function emailForIdentifier(identifier: string): Promise<string | null> {
  const normalized = normalizeAuthIdentifier(identifier);
  if (normalized.kind === 'email') return normalized.value;
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const profile = await supabaseAdmin.from('profiles').select('id').ilike('username', normalized.value).maybeSingle();
  if (profile.error || !profile.data) return null;
  const account = await supabaseAdmin.auth.admin.getUserById(profile.data.id);
  return account.error || !account.data.user?.email ? null : account.data.user.email;
}

export const signInWithIdentifier = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => credentials.parse(input))
  .handler(async ({ data }) => {
    const email = await emailForIdentifier(data.identifier);
    // Use one generic response for unknown usernames, unknown emails and wrong passwords.
    if (!email) throw new Error('Invalid login credentials');
    const result = await authClient().auth.signInWithPassword({ email, password: data.password, options: data.captchaToken ? { captchaToken: data.captchaToken } : undefined });
    if (result.error || !result.data.session) throw new Error('Invalid login credentials');
    return { accessToken: result.data.session.access_token, refreshToken: result.data.session.refresh_token };
  });

export const resetPasswordForIdentifier = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => resetInput.parse(input))
  .handler(async ({ data }) => {
    // Anonymous reset requests must pass the security check on the server, not just in the browser.
    const { getRequest } = await import('@tanstack/react-start/server');
    const { teamTestBackend } = await import('./teamTestEnvironment');
    const configured = teamTestBackend(process.env) ? process.env['TEAM_TEST_PUBLIC_ORIGIN'] : undefined;
    const redirectTo = validateResetRedirect(data.redirectTo, [new URL(getRequest().url).origin, ...(configured ? [configured] : [])]);
    const { isCaptchaExemptHost, resetCaptchaRule } = await import('./captchaGate');
    const enforced = process.env['AUTH_CAPTCHA_ENFORCED'] === 'true';
    const rule = resetCaptchaRule({ configured: !!process.env['TURNSTILE_SECRET_KEY'], enforcedBySignInService: enforced, exemptHost: isCaptchaExemptHost(new URL(getRequest().url).hostname), hasToken: !!data.captchaToken });
    if (rule === 'refuse') throw new Error('Please complete the security check and try again.');
    if (rule === 'verify') {
      const { verifyTurnstileToken } = await import('./turnstile.server');
      const verdict = await verifyTurnstileToken(data.captchaToken!, 'password_reset').catch(() => null);
      if (!verdict?.success) throw new Error('Security check failed. Please try again.');
    }
    const serviceToken = rule === 'service' ? data.captchaToken : undefined;
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { claimPublicAction } = await import('./publicActionLimits.server');
    const req = getRequest();
    const ip = req.headers.get('cf-connecting-ip') || 'unavailable';
    // Independent account and source quotas, including unknown identifiers; never reveal existence.
    const sourceAllowed = await claimPublicAction(supabaseAdmin, 'reset-source', ip, 20);
    if (!sourceAllowed) return { ok: true as const };
    const accountAllowed = await claimPublicAction(supabaseAdmin, 'reset-account', data.identifier, 3);
    if (!accountAllowed) return { ok: true as const };
    const email = await emailForIdentifier(data.identifier);
    if (email) {
      const result = await authClient().auth.resetPasswordForEmail(email, { redirectTo, ...(serviceToken ? { captchaToken: serviceToken } : {}) });
      if (result.error && /rate|too many|limit/i.test(result.error.message)) throw new Error('Too many attempts. Please wait a minute and try again.');
    }
    // Do not reveal whether the identifier belongs to an account or which email received the link.
    return { ok: true as const };
  });
