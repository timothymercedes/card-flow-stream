// Single entry point for the PullBid Live logo shown inside the website.
// branding/official-logo.webp is the owner's approved artwork, byte-for-byte as supplied:
// never redraw, simplify, recolor or crop it; size it by height with width auto.
import officialLogo from "../../branding/official-logo.webp";

/** Pixel size of the supplied artwork, for width/height attributes (keeps its proportions). */
export const BRAND_LOGO_SIZE = { width: 512, height: 268 } as const;
/** Official PullBid Live logo, for larger placements. */
export const brandLogo: string = officialLogo;
import headerLogo from "../../branding/header-logo.webp";
/** Owner's pullbid_logo.png (already transparent), only scaled down: the top bar logo with no black box behind it. */
export const brandHeaderLogo: string = headerLogo;
export const BRAND_HEADER_LOGO_SIZE = { width: 243, height: 240 } as const;
/** Same official artwork, for headers and other small placements. */
export const brandMark: string = officialLogo;
