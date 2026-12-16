import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { CERT_GRADERS, unverifiedCertificate, type CertificateResult } from './grading';
import { lookupCertificate } from './gradingProvider';
export const certificateSchema = z.object({ grader: z.enum(CERT_GRADERS), cert: z.string().trim().regex(/^\d{4,20}$/) });
export const verifyCertificate = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => certificateSchema.parse(input))
  .handler(async ({ data, context }): Promise<CertificateResult> => {
    const refuse = (message: string): CertificateResult => ({ ...unverifiedCertificate(data), status: 'unavailable', message });
    // Paid provider lookups: only an account in good standing, and at most 20 an hour per member, counted in the database.
    const active = await context.supabase.rpc('security_actor_active');
    if (active.error || active.data !== true) return refuse('Certificate checks are not available for this account.');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`certificate-check:${context.userId}`));
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const quota = await supabaseAdmin.rpc('claim_security_request', { _key_hash: hash, _max: 20, _seconds: 3600 });
    if (quota.error || quota.data !== true) return refuse('You have checked many certificates recently. Please try again in an hour.');
    const psaToken = process.env['PSA_API_TOKEN'];
    // Partner consent and a credential are both required before calling a paid service.
    const gemrateKey = process.env['GRADING_GEMRATE_APPROVED'] === 'true' ? process.env['GEMRATE_API_KEY'] : undefined;
    return lookupCertificate(data, { ...(psaToken ? { psaToken } : {}), ...(gemrateKey ? { gemrateKey } : {}) });
  });