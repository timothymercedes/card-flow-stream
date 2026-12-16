/**
 * PullBid Live email look: black and gold with the official logo (Owner rule, Dec 15 2026).
 * The page stays white so every mail app shows it reliably; black bands and gold buttons carry
 * their own colours, so they read the same in Light and Dark appearance.
 */
export const BRAND = {
  black: '#0b0b0c',
  ink: '#111111',
  text: '#33363d',
  muted: '#5f6368',
  gold: '#d4af37',
  goldOnWhite: '#7a5c00',
  cream: '#efe7cf',
  line: '#e6dfc8',
  panel: '#faf7ee',
} as const

/** Primary action: gold with black text (about 9:1 contrast). */
export const goldButton = {
  backgroundColor: BRAND.gold,
  color: BRAND.ink,
  fontSize: '15px',
  fontWeight: 700 as const,
  borderRadius: '8px',
  padding: '13px 26px',
  textDecoration: 'none',
  display: 'inline-block',
}
/** Secondary action: black with gold text. */
export const darkButton = { ...goldButton, backgroundColor: BRAND.black, color: BRAND.gold, fontSize: '14px', padding: '11px 20px' }
export const brandLink = { color: BRAND.goldOnWhite, textDecoration: 'underline' }
export const brandHero = { backgroundColor: BRAND.black, borderRadius: '0 0 14px 14px', padding: '6px 24px 26px', margin: '0 0 20px' }
export const brandEyebrow = { color: BRAND.gold, fontSize: '11px', letterSpacing: '2px', fontWeight: 700 as const, margin: '0 0 8px' }
