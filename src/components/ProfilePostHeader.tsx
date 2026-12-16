import { EarlyMemberMark } from "@/components/EarlyMemberMark";
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Globe2, Lock, Pin } from 'lucide-react';
import { PostTime } from '@/components/PageKit';
import { FeedAuthorAvatar } from '@/components/FeedAuthorAvatar';

/** The one header every post on a profile uses: the member's own picture, name, date and time, audience and the permitted controls. */
export function ProfilePostHeader({ userId, username, iso, audience, pinned = false, context, controls }: {
  userId?: string | null; username: string; iso: string; audience?: string | null; pinned?: boolean;
  /** Extra words after the name, such as the community it was posted in. */ context?: ReactNode; controls?: ReactNode;
}) {
  const AudienceIcon = audience === 'Public' ? Globe2 : Lock;
  return (
    <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5" data-testid="profile-post-header">
      {userId ? <FeedAuthorAvatar userId={userId} username={username} sizeClass="h-10 w-10" /> : <span className="h-10 w-10 rounded-full bg-muted" aria-hidden="true" />}
      <div className="min-w-0">
        <p className="break-words text-sm font-semibold"><Link to="/@{$username}" params={{ username }} className="text-primary">@{username}</Link>{userId ? <> <EarlyMemberMark userId={userId} /></> : null}{context}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          {pinned && <Pin className="h-3 w-3 text-primary" aria-label="Pinned" />}
          <PostTime iso={iso} />
          {audience && <><span aria-hidden="true">·</span><span className="inline-flex items-center gap-1"><AudienceIcon className="h-3 w-3" aria-hidden="true" />{audience}</span></>}
        </p>
      </div>
      {controls ? <div className="flex shrink-0 items-center gap-0.5">{controls}</div> : <span />}
    </header>
  );
}
