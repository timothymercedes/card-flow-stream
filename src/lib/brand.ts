// One complete approved artwork for every public website placement.
// Lossless proportional resize of the owner's Dec 10 upload; never crop or redraw.
import officialLogo from "@/assets/branding/pullbid-logo.webp.asset.json";
// The same artwork, resized proportionally and losslessly to 256px for the small top-bar and footer placements, so
// every page no longer downloads the full 640px file (418 KB) for a logo shown about 50px tall.
import headerLogo from "@/assets/branding/pullbid-logo-header.webp.asset.json";

export const BRAND_LOGO_SIZE = { width: 640, height: 640 } as const;
export const BRAND_HEADER_LOGO_SIZE = { width: 256, height: 256 } as const;
export const brandLogo: string = officialLogo.url;
export const brandHeaderLogo: string = headerLogo.url;
export const brandMark: string = brandLogo;
