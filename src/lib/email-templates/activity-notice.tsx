import React from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

const SITE_URL = 'https://pullbidlive.com'

// One short notice for a new private message, reply, mention or reaction. Never includes the message text.
const ActivityNoticeEmail = ({ headline, detail, path }: { headline?: string; detail?: string; path?: string }) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{headline || 'You have new activity on PullBid Live'}</Preview>
    <Body style={{ backgroundColor: '#ffffff', fontFamily: 'Arial, Helvetica, sans-serif', margin: 0, padding: 0 }}>
      <Container style={{ maxWidth: '520px', margin: '0 auto', padding: '24px 20px' }}>
        <Text style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '2px', color: '#059669', margin: '0 0 8px' }}>PULLBID LIVE</Text>
        <Heading style={{ fontSize: '20px', color: '#111827', margin: '0 0 8px' }}>{headline || 'You have new activity'}</Heading>
        <Text style={{ fontSize: '14px', lineHeight: '22px', color: '#374151', margin: '0 0 20px' }}>{detail || 'Open PullBid Live to see it.'}</Text>
        <Section style={{ margin: '0 0 24px' }}>
          <Button href={`${SITE_URL}${path && path.startsWith('/') ? path : '/messages'}`} style={{ backgroundColor: '#059669', color: '#ffffff', borderRadius: '8px', padding: '12px 20px', fontSize: '14px', fontWeight: 700, textDecoration: 'none' }}>Open PullBid Live</Button>
        </Section>
        <Hr style={{ borderColor: '#e5e7eb', margin: '0 0 12px' }} />
        <Text style={{ fontSize: '12px', lineHeight: '18px', color: '#6b7280', margin: 0 }}>
          You get this email because email alerts are on for this kind of activity. Change or turn them off any time at {SITE_URL}/settings under Notifications.
        </Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: ActivityNoticeEmail,
  subject: (data: Record<string, any>) => String(data['headline'] || 'New activity on PullBid Live').slice(0, 120),
  displayName: 'Activity notice (messages, replies, mentions)',
  previewData: { headline: '@collector sent you a message', detail: 'Open PullBid Live to read and reply.', path: '/messages' },
} satisfies TemplateEntry
