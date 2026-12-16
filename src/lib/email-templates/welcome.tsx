import React from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { EmailLogo } from './email-logo'
import { BRAND, brandEyebrow, brandHero, brandLink, darkButton, goldButton } from './email-brand'

const SITE_URL = 'https://pullbidlive.com'

// Wording approved by the Owner (Dec 15 2026). Each step names a part of PullBid Live; buttons open working pages only.
const STEPS: Array<[string, string]> = [
  ['1. Make Your Profile Yours', 'Personalize your profile, express yourself, showcase your interests and connect with others.'],
  ['2. Discover & Shop', 'Explore Marketplace and PB Bazaar, with PB Hub coming soon. Discover exciting products, unique finds and new shopping opportunities.'],
  ['3. Live Auctions — Bid. Sell. Win.', 'Experience the excitement of real-time auctions, interact with sellers and place bids. Apply to become a seller and host your own live auctions.'],
  ['4. Flex Live — Your Live. Your Vibe.', "Go live, showcase your passions, share your talents, entertain, have conversations and connect with your audience. Going live isn't just about selling — it's about being yourself."],
  ['5. Connect & Create', 'Share posts, create Reels, discover new content, follow your favorite creators and build meaningful connections within our community.'],
  ['6. Start Your Seller Journey', 'Turn your passion into opportunity. Apply to become a seller, customize your storefront, grow your audience and build your business.'],
  ['7. Discover Rewards', 'Explore available rewards, participate in eligible activities and unlock new opportunities as you engage with PullBid Live.'],
]

const WelcomeEmail = ({ username, siteUrl }: { username?: string; siteUrl?: string }) => {
  const base = siteUrl || SITE_URL
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>Your marketplace. Your community. Your opportunity.</Preview>
      <Body style={main}>
        <Container style={container}>
          <EmailLogo joined />
          <Section style={brandHero}>
            <Text style={brandEyebrow}>PULLBID LIVE</Text>
            <Heading style={h1}>Welcome to PullBid Live{username ? `, @${username}` : ''}!</Heading>
            <Text style={heroText}>Welcome to a world where shopping, live entertainment, entrepreneurship, creativity and social connections come together.</Text>
            <Text style={heroText}>Whether you're here to shop, sell, go live, showcase your talents or connect with others, there's a place for you at PullBid Live.</Text>
            <Text style={tagline}>Your marketplace. Your community. Your opportunity.</Text>
          </Section>
          <Section style={card}>
            {STEPS.map(([title, body]) => (
              <Text key={title} style={step}><strong style={stepTitle}>{title}</strong><br />{body}</Text>
            ))}
          </Section>
          <Section style={{ textAlign: 'center', margin: '22px 0 8px' }}>
            <Text style={closing}>One platform. Endless possibilities.<br />Your journey starts here.</Text>
            <Button href={`${base}/onboarding`} style={goldButton}>Start Exploring</Button>
          </Section>
          <Section style={{ textAlign: 'center', margin: '0 0 22px' }}>
            <Button href={`${base}/live`} style={secondary}>Explore Live Shows</Button>
            <Button href={`${base}/showoff`} style={secondary}>Discover Flex Live</Button>
            <Button href={`${base}/sell`} style={secondary}>Become a Seller</Button>
          </Section>
          <Hr style={hr} />
          <Text style={footer}>Questions? Visit <Link href={`${base}/support`} style={brandLink}>{base.replace(/^https?:\/\//, '')}/support</Link> any time — we are happy to help. — The PullBid Live Team</Text>
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: WelcomeEmail,
  subject: 'Welcome to PullBid Live',
  displayName: 'Welcome',
  previewData: { username: 'member' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif', margin: 0 }
const container = { padding: '24px 16px', maxWidth: '560px', margin: '0 auto' }
const h1 = { color: '#ffffff', fontSize: '24px', lineHeight: '1.25', fontWeight: 800 as const, margin: '0 0 12px' }
const heroText = { color: BRAND.cream, fontSize: '15px', lineHeight: '1.55', margin: '0 0 10px' }
const tagline = { color: BRAND.gold, fontSize: '15px', fontWeight: 700 as const, lineHeight: '1.5', margin: '14px 0 0' }
const card = { border: `1px solid ${BRAND.line}`, borderRadius: '12px', padding: '8px 20px', backgroundColor: BRAND.panel }
const step = { fontSize: '14px', color: BRAND.text, lineHeight: '1.55', margin: '14px 0' }
const stepTitle = { color: BRAND.ink, fontSize: '15px' }
const closing = { fontSize: '16px', fontWeight: 700 as const, color: BRAND.ink, lineHeight: '1.5', margin: '0 0 16px' }
const secondary = { ...darkButton, margin: '6px 4px' }
const hr = { borderColor: BRAND.line, margin: '16px 0' }
const footer = { fontSize: '12px', color: BRAND.muted, lineHeight: '1.5' }
