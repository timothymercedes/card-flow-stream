import { backendRef, outsideProduction, teamTestOrigin } from "./teamTestEnvironment";

export const OFFICIAL_SITE_URL = "https://pullbidlive.com";
const officialOrigins = new Set([OFFICIAL_SITE_URL, "https://www.pullbidlive.com", "https://card-flow-stream.lovable.app"]);
/** Public address of each separate test copy, by its backend. A preview address would ask members to sign in to the building tool. */
const TEST_COPY_SITES: Record<string, string> = {};

/**
 * The site an email's buttons open. The official site everywhere except a separate test copy,
 * whose emails must open that copy: a test order or message does not exist on the official site.
 */
export function emailSiteUrl(env: Record<string, string | undefined>): string {
  if (!outsideProduction(env)) return OFFICIAL_SITE_URL;
  const ref = backendRef(env["SUPABASE_URL"]);
  return (ref ? TEST_COPY_SITES[ref] : undefined) ?? teamTestOrigin(env, officialOrigins) ?? OFFICIAL_SITE_URL;
}
