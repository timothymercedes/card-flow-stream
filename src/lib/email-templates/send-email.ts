import * as React from 'react'
import { render } from '@react-email/render'
import { EmailAPIError, sendLovableEmail } from '@lovable.dev/email-js'
import { TEMPLATES } from './registry'

// Server-only: reads LOVABLE_API_KEY. Never import from client components.

// Configuration baked in at scaffold time
const SITE_NAME = "PullBid Live"
// SENDER_DOMAIN is the verified sender FQDN: a delegated subdomain (e.g., "notify.example.com"), or, on a
// domain registered through Lovable, the domain itself or a name under it (e.g., "example.com", "app.example.com").
// It MUST match the sender verified in Lovable's email setup.
const SENDER_DOMAIN = "notify.pullbidlive.com"
// FROM_DOMAIN is the domain shown in the From: header (e.g., "example.com").
// Can be the root domain when display_from_root is enabled — this is cosmetic only.
const FROM_DOMAIN = "pullbidlive.com"

export type SendTemplateEmailResult =
  | { sent: true }
  | { sent: false; reason: 'recipient_suppressed' | 'test_backend_recipient_not_authorized' | 'preview_not_sent' }

/**
 * A draft or team test copy holds test accounts with made-up addresses. From such a backend an email goes out only to
 * an address the Owner listed in TEST_EMAIL_RECIPIENTS (comma-separated); everything else is skipped, never attempted.
 */
export function testBackendEmailAllowed(to: string, env: Record<string, string | undefined>): boolean {
  const list = (env['TEST_EMAIL_RECIPIENTS'] ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
  return list.includes(to.trim().toLowerCase())
}

export interface SendTemplateEmailOptions {
  templateData?: Record<string, any>
  /** Dedupes retries of the same logical send; defaults to a random UUID (no dedupe). */
  idempotencyKey?: string
  replyTo?: string
}

/**
 * Renders a registered template and sends it through Lovable's managed email
 * API. Suppression, retries, and rate limits are enforced by Lovable
 * server-side. A suppressed recipient is an expected outcome
 * ({ sent: false }); any other failure throws — EmailAPIError exposes
 * .code and .status for branching.
 */
export async function sendTemplateEmail(
  templateName: string,
  to: string,
  options: SendTemplateEmailOptions = {}
): Promise<SendTemplateEmailResult> {
  const apiKey = process.env['LOVABLE_API_KEY']
  if (!apiKey) {
    throw new Error('LOVABLE_API_KEY is not configured')
  }

  const template = TEMPLATES[templateName]
  if (!template) {
    throw new Error(
      `Template '${templateName}' not found. Available: ${Object.keys(TEMPLATES).join(', ')}`
    )
  }

  // Template-level `to` takes precedence — notification templates always
  // send to their fixed address.
  const recipient = template.to || to
  if (!recipient) {
    throw new Error('Recipient is required (the template defines no fixed recipient)')
  }

  const { outsideProduction } = await import('@/lib/teamTestEnvironment')
  if (outsideProduction(process.env) && !testBackendEmailAllowed(recipient, process.env)) {
    return { sent: false, reason: 'test_backend_recipient_not_authorized' }
  }

  // A preview works on the real member records: an email from there would reach a real inbox.
  const { previewOnLiveRecords, PREVIEW_NOT_SENT_REASON } = await import('@/lib/paymentClients.server')
  if (previewOnLiveRecords()) return { sent: false, reason: PREVIEW_NOT_SENT_REASON }

  const { emailSiteUrl } = await import('@/lib/emailLinks')
  // Buttons open the site this email was sent from (the official site, or a separate test copy).
  const templateData = { siteUrl: emailSiteUrl(process.env), ...(options.templateData ?? {}) }
  const element = React.createElement(template.component, templateData)
  const html = await render(element)
  const text = await render(element, { plainText: true })
  const subject =
    typeof template.subject === 'function'
      ? template.subject(templateData)
      : template.subject

  try {
    await sendLovableEmail(
      {
        to: recipient,
        from: { name: SITE_NAME, address: `noreply@${FROM_DOMAIN}` },
        sender_domain: SENDER_DOMAIN,
        subject,
        html,
        text,
        purpose: 'transactional',
        label: templateName,
        idempotency_key: options.idempotencyKey || crypto.randomUUID(),
        ...(options.replyTo ? { reply_to: options.replyTo } : {}),
      },
      { apiKey, sendUrl: process.env['LOVABLE_SEND_URL'] }
    )
  } catch (error) {
    if (error instanceof EmailAPIError && error.code === 'recipient_suppressed') {
      return { sent: false, reason: 'recipient_suppressed' }
    }
    throw error
  }

  return { sent: true }
}
