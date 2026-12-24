import { StorageVideo } from '@/components/StorageMedia';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNearViewport } from '@/hooks/useNearViewport';
import { supabase } from '@/integrations/supabase/client';
import { PersonalPhotoViewer, type PhotoMeta } from './PersonalPhotoViewer';
import type { PicturePost } from './PictureDetails';
import { useStaffAccessHeaders } from './security/StaffAccessGate';
import { personalMediaStore } from '@/lib/personalMediaStore';

/** Media fetched through the server authorization route only. */
export function PersonalVisitorMedia({ id, kind, viewer, meta, postId, post, children }: { /** Who posted the picture, its caption and its post, shown when it is opened. */ post?: PicturePost | null | undefined; id: string; kind: string; viewer: string | undefined; meta?: PhotoMeta; /** The picture's own Community post, so it can be reacted to, commented on and shared where it opens. */ postId?: string | null; /** Draws the authorized picture itself instead of the standard enlargeable one. */ children?: (url: string) => ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // Nothing is downloaded until the picture or video is close to the screen, and a download that is
  // no longer wanted (the visitor left, or it was replaced) is stopped instead of left running.
  const holder = useRef<HTMLDivElement>(null);
  const near = useNearViewport(holder);
  const staffHeaders = useStaffAccessHeaders();
  const staffSession = staffHeaders['X-Staff-Access'] ?? null;
  useEffect(() => {
    if (!near) return;
    // Cards showing the same picture share one download; the key names the viewer so accounts never share bytes.
    const load = async (signal: AbortSignal) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch(`/api/personal-media/${id}`, { headers: token ? { Authorization: `Bearer ${token}`, ...(staffSession ? { 'X-Staff-Access': staffSession } : {}) } : {}, cache: 'no-store', signal });
      return res.ok ? res.blob() : null;
    };
    const off = personalMediaStore.subscribe(`${viewer ?? 'guest'}|${staffSession ?? ''}|${id}`, load, (s) => { setUrl(s.url); setUnavailable(s.unavailable); });
    return () => { off(); setUrl(null); setUnavailable(false); };
  }, [id, viewer, near, staffSession]);
  if (!url) return <div ref={holder} className="personal-empty" role="status">{unavailable ? 'Media unavailable' : 'Loading media…'}</div>;
  if (children && kind !== 'video') return <>{children(url)}</>;
  return kind === 'video' ? <StorageVideo src={url} controls playsInline preload="metadata" className="pb-video" aria-label="Post video" /> : <PersonalPhotoViewer key={url} src={url} alt="Profile photograph" meta={meta} postId={postId ?? null} post={post} />;
}
