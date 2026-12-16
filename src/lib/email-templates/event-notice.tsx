import React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { EmailLogo } from './email-logo'
import { BRAND, brandEyebrow, brandHero, goldButton } from './email-brand'
import { EVENT_EMAILS, type EventEmailKind } from '@/lib/eventEmails'

const SITE_URL = 'https://pullbidlive.com'

interface Props { headline?: string; detail?: string; reference?: string; path?: string; siteUrl?: string }

/**
 * One black-and-gold notice per event kind (seller approval, tracking, delivery, Local Pickup, refunds and disputes,
 * security alerts, support tickets, rewards). The wording comes from the server handler of that feature; it never
 * carries message text, addresses, codes or card details.
 */
function eventNotice(kind: EventEmailKind) {
  const cfg = EVENT_EMAILS[kind]
  const EventNotice = ({ headline, detail, reference, path, siteUrl }: Props) => {
    const base = siteUrl || SITE_URL
    const target = path && path.startsWith('/') && !path.startsWith('//') ? path : cfg.path
    return (
      <Html lang="en" dir="ltr">
        <Head />
        <Preview>{headline || cfg.headline}</Preview>
        <Body style={{ backgroundColor: '#ffffff', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif', margin: 0, padding: 0 }}>
          <Container style={{ maxWidth: '560px', margin: '0 auto', padding: '24px 20px' }}>
            <EmailLogo joined />
            <Section style={brandHero}>
              <Text style={brandEyebrow}>PULLBID LIVE · {cfg.eyebrow}</Text>
              <Heading style={{ color: '#ffffff', fontSize: '22px', fontWeight: 800, lineHeight: '1.3', margin: '0 0 10px' }}>{headline || cfg.headline}</Heading>
              <Text style={{ color: BRAND.cream, fontSize: '15px', lineHeight: '1.55', margin: 0 }}>{detail || cfg.detail}</Text>
            </Section>
            {reference && (
              <Section style={{ border: `1px solid ${BRAND.line}`, borderRadius: '12px', backgroundColor: BRAND.panel, padding: '4px 18px', margin: '0 0 20px' }}>
                <Text style={{ fontSize: '13px', color: BRAND.muted, margin: '10px 0' }}>Reference: <strong style={{ color: BRAND.goldOnWhite, fontFamily: 'monospace' }}>{reference}</strong></Text>
              </Section>
            )}
            <Section style={{ textAlign: 'center', margin: '4px 0 24px' }}>
              <Button href={`${base}${target}`} style={goldButton}>{cfg.button}</Button>
            </Section>
            <Text style={{ fontSize: '12px', lineHeight: '18px', color: BRAND.muted, margin: 0 }}>{cfg.footer.replace('{site}', base)}</Text>
          </Container>
        </Body>
      </Html>
    )
  }
  return {
    component: EventNotice,
    subject: (d: Record<string, any>) => String(d['headline'] || cfg.headline).slice(0, 120),
    displayName: cfg.displayName,
    previewData: { headline: cfg.headline, detail: cfg.detail, ...(cfg.previewReference ? { reference: cfg.previewReference } : {}) },
  } satisfies TemplateEntry
}

export const eventTemplates: Record<string, TemplateEntry> = Object.fromEntries(
  (Object.keys(EVENT_EMAILS) as EventEmailKind[]).map((kind) => [EVENT_EMAILS[kind].template, eventNotice(kind)]),
)
