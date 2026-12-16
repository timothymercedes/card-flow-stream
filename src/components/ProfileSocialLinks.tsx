import { ExternalLink } from 'lucide-react';
import { SOCIAL_LABEL, type SocialLink } from '@/lib/siteContent';

/** A member's own social links. They open in a new tab and pass nothing about this site to the other website. */
export function ProfileSocialLinks({ links, className = '' }: { links: readonly SocialLink[] | null | undefined; className?: string }) {
  if (!links?.length) return null;
  return (
    <ul aria-label="Social links" data-testid="profile-social-links" className={`flex flex-wrap gap-2 ${className}`}>
      {links.map((l) => (
        <li key={l.platform}>
          <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 text-sm font-semibold hover:border-primary">
            {SOCIAL_LABEL[l.platform]}<ExternalLink className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}
