import React from 'react'
import { Img, Section } from '@react-email/components'
import { BRAND } from './email-brand'

// The official PullBid Live artwork, served from the brand's own address so no email shows a third-party host.
export const EMAIL_LOGO_URL = 'https://pullbidlive.com/logo.png'

/** Brand header shown at the top of every sign-in and app email: the official logo on black with a gold rule. */
export const EmailLogo = ({ joined = false }: { joined?: boolean }) => (
  <Section style={{ backgroundColor: BRAND.black, borderBottom: joined ? '0' : `3px solid ${BRAND.gold}`, borderRadius: joined ? '14px 14px 0 0' : '14px', padding: '18px 24px', margin: joined ? '0' : '0 0 22px', textAlign: 'center' }}>
    <Img src={EMAIL_LOGO_URL} width="64" height="64" alt="PullBid Live" style={{ display: 'inline-block', borderRadius: '14px', border: '0' }} />
  </Section>
)
