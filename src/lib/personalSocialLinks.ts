// A member's own social links on their personal profile (pure, client-safe). They are separate from the company's
// footer links: each must be a secure address on that network's own website, one per network, at most eight.
import { SOCIAL_LABEL, SOCIAL_PLATFORMS, safeSocial, type SocialLink, type SocialPlatform } from "./siteContent";

export const MAX_PERSONAL_LINKS = 8;
export type PersonalLinkFields = Record<SocialPlatform, string>;
export const emptyLinkFields = (): PersonalLinkFields => Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p, ""])) as PersonalLinkFields;

/** What a member typed, with "https://" added when they left it out. */
const typed = (raw: unknown) => { const t = typeof raw === "string" ? raw.trim() : ""; return t && !/^[a-z][a-z0-9+.-]*:/i.test(t) ? `https://${t}` : t; };

/** Untrusted input (the form, or a saved record) to the links the profile may show. Anything unsafe is dropped. */
export function normalizePersonalLinks(raw: unknown): SocialLink[] {
  const out: SocialLink[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const link = safeSocial(r["platform"], typed(r["url"]));
    if (link && !out.some((l) => l.platform === link.platform)) out.push(link);
    if (out.length >= MAX_PERSONAL_LINKS) break;
  }
  return out;
}
export const linkFields = (links: readonly SocialLink[]): PersonalLinkFields => { const f = emptyLinkFields(); for (const l of links) f[l.platform] = l.url; return f; };
export const fieldsToLinks = (fields: PersonalLinkFields) => SOCIAL_PLATFORMS.filter((p) => fields[p].trim()).map((p) => ({ platform: p, url: fields[p].trim() }));
/** The first address that cannot be saved, in words the member can act on; null when every filled field is fine. */
export function personalLinksProblem(fields: PersonalLinkFields): string | null {
  for (const p of SOCIAL_PLATFORMS) if (fields[p].trim() && !safeSocial(p, typed(fields[p]))) return `That ${SOCIAL_LABEL[p]} link does not lead to ${SOCIAL_LABEL[p]}. Paste the full link to your ${SOCIAL_LABEL[p]} page.`;
  return null;
}
