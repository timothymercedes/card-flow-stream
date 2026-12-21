import { StorageVideo } from '@/components/StorageMedia';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNearViewport } from '@/hooks/useNearViewport';
import { supabase } from '@/integrations/supabase/client';
import { PersonalPhotoViewer, type PhotoMeta } from './PersonalPhotoViewer';
import type { PicturePost } from './PictureDetails';
import { useStaffAccessHeaders } from './security/StaffAccessGate';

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
    let blob: string | null = null; let cancelled = false; let generation = 0; let inFlight: AbortController | null = null;
    const clear = () => { if (blob) URL.revokeObjectURL(blob); blob = null; if (!cancelled) setUrl(null); };
    clear(); setUnavailable(false);
    const reload = async () => {
      const current = ++generation;
      inFlight?.abort(); const controller = inFlight = new AbortController();
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/personal-media/${id}`, { headers: token ? { Authorization: `Bearer ${token}`, ...(staffSession ? { 'X-Staff-Access': staffSession } : {}) } : {}, cache: 'no-store', signal: controller.signal });
        if (cancelled || current !== generation) return;
        if (!res.ok) { clear(); setUnavailable(true); return; }
        const bytes = await res.blob();
        if (cancelled || current !== generation) return;
        clear(); blob = URL.createObjectURL(bytes); setUrl(blob); setUnavailable(false);
      } catch { if (!cancelled && current === generation) { clear(); setUnavailable(true); } }
    };
    const recheck = () => { if (document.hidden) { ++generation; inFlight?.abort(); clear(); } else void reload(); };
    void reload();
    const timer = window.setInterval(recheck, 60_000);
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { cancelled = true; ++generation; inFlight?.abort(); clear(); window.clearInterval(timer); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, [id, viewer, near, staffSession]);
  if (!url) return <div ref={holder} className="personal-empty" role="status">{unavailable ? 'Media unavailable' : 'Loading media…'}</div>;
  if (children && kind !== 'video') return <>{children(url)}</>;
  return kind === 'video' ? <StorageVideo src={url} controls playsInline preload="metadata" className="pb-video" aria-label="Post video" /> : <PersonalPhotoViewer key={url} src={url} alt="Profile photograph" meta={meta} postId={postId ?? null} post={post} />;
}
