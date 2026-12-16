import React from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { EmailLogo } from './email-logo'

const SITE_URL = 'https://pullbidlive.com'

interface Line { orderNumber: string; title: string; amount: string; parts?: Array<{ label: string; amount: string }> }
interface Props { username?: string; lines?: Line[]; total?: string; division?: string; ordersPath?: string; evidenceNote?: boolean; siteUrl?: string }

const OrderReceipt = ({ username, lines = [], total, division = 'Marketplace', ordersPath = '/orders', evidenceNote = false, siteUrl }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`Payment confirmed${lines[0] ? ` — order ${lines[0].orderNumber}` : ''}`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <EmailLogo />
        <Section style={hero}>
          <Text style={eyebrow}>PULLBID LIVE · {division.toUpperCase()}</Text>
          <Heading style={h1}>Payment confirmed ✅</Heading>
          <Text style={heroText}>{username ? `Thanks, @${username}! ` : 'Thanks! '}We received your payment. Keep your order number handy if you contact support.</Text>
        </Section>
        <Section style={card}>
          {lines.map((l) => (
            <Text key={l.orderNumber + l.title} style={row}><strong style={mono}>{l.orderNumber}</strong><br />{l.title} — {l.amount}{(l.parts ?? []).map((p) => <React.Fragment key={p.label}><br /><span style={part}>{p.label}: {p.amount}</span></React.Fragment>)}</Text>
          ))}
          {total && <><Hr style={hr} /><Text style={totalStyle}>Total paid: {total}</Text></>}
        </Section>
        {evidenceNote && <Text style={row}>📸 Your item was photographed on camera at the moment of sale. Sign in and open your order to see the photo and the short sale clip — they are private to you, the seller and our support team.</Text>}
        <Section style={{ textAlign: 'center', margin: '8px 0 24px' }}>
          <Button href={`${siteUrl || SITE_URL}${ordersPath}`} style={button}>View my orders</Button>
        </Section>
        <Text style={footer}>Questions? Visit {siteUrl || SITE_URL}/support and share the last 4 digits of your order number. — The PullBid Live Team</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: OrderReceipt,
  subject: (d: Record<string, any>) => `Payment confirmed${d?.lines?.[0]?.orderNumber ? ` — ${d.lines[0].orderNumber}` : ''}`,
  displayName: 'Payment receipt',
  previewData: { username: 'member', division: 'Marketplace', total: '$42.50', lines: [{ orderNumber: 'PB-20261130-4821', title: 'Wireless earbuds', amount: '$42.50', parts: [{ label: 'Item', amount: '$35.00' }, { label: 'Shipping', amount: '$4.75' }, { label: 'Sales tax', amount: '$1.20' }, { label: 'Card processing fee', amount: '$1.55' }] }] },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif' }
const container = { padding: '24px', maxWidth: '560px' }
const hero = { backgroundColor: '#0b0b0c', borderRadius: '16px', padding: '28px 24px', margin: '0 0 20px' }
const eyebrow = { color: '#d4af37', fontSize: '11px', letterSpacing: '2px', fontWeight: 700 as const, margin: '0 0 8px' }
const h1 = { color: '#ffffff', fontSize: '24px', fontWeight: 800 as const, margin: '0 0 10px' }
const heroText = { color: '#efe7cf', fontSize: '15px', lineHeight: '1.5', margin: 0 }
const card = { border: '1px solid #e5e7eb', borderRadius: '12px', padding: '8px 20px', backgroundColor: '#fafafa' }
const row = { fontSize: '14px', color: '#374151', lineHeight: '1.5', margin: '12px 0' }
const part = { color: '#6b7280', fontSize: '13px' }
const mono = { fontFamily: 'monospace', color: '#7a5c00' }
const totalStyle = { fontSize: '16px', fontWeight: 700 as const, color: '#111827', margin: '8px 0' }
const button = { backgroundColor: '#d4af37', color: '#111111', borderRadius: '999px', padding: '12px 28px', fontWeight: 700 as const, fontSize: '15px', textDecoration: 'none' }
const hr = { borderColor: '#e5e7eb', margin: '12px 0' }
const footer = { fontSize: '12px', color: '#5f6368', lineHeight: '1.5' }
