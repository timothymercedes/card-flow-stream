// One complete approved artwork for every public website placement.
// Lossless proportional resize of the owner's Dec 10 upload; never crop or redraw.
import officialLogo from "@/assets/branding/pullbid-logo.webp.asset.json";

export const BRAND_LOGO_SIZE = { width: 640, height: 640 } as const;
export const BRAND_HEADER_LOGO_SIZE = BRAND_LOGO_SIZE;
export const brandLogo: string = officialLogo.url;
export const brandHeaderLogo: string = brandLogo;
export const brandMark: string = brandLogo;
