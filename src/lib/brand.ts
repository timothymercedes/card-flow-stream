// Single entry point for PullBid Live brand images used by the website.
// The files live in /branding and are rebuilt by branding/build.py.
import websiteLogo from "../../branding/website-logo.webp";
import compactLogo from "../../branding/compact-logo.webp";

/** PB + PULLBID + LIVE lockup, transparent, for placements of about 80px and up. */
export const brandLogo: string = websiteLogo;
/** PB + LIVE mark, transparent, for headers and other small placements. */
export const brandMark: string = compactLogo;
