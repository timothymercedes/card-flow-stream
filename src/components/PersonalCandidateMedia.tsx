import { StorageVideo } from '@/components/StorageMedia';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNearViewport } from '@/hooks/useNearViewport';
import { supabase } from '@/integrations/supabase/client';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';
import type { PicturePost } from './PictureDetails';

/** Authenticated blob delivery: no public URL, signed URL or raw-URL fallback.
 * Re-fetches after focus; revokes object URLs on unmount/viewer changes. */
export function PersonalCandidateMedia({ path, kind, viewer, alt, post, children }: { /** Who posted the picture, its caption and its post, shown when it is opened. */ post?: PicturePost | null | undefined; path: string; kind: string; viewer: string; alt: string; /** Draws the authorized picture itself instead of the standard enlargeable one. */ children?: (url: string, failed: () => void) => ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [decodeFailed, setDecodeFailed] = useState<string|null>(null);
  // Nothing is downloaded until the picture or video is close to the screen.
  const holder = useRef<HTMLDivElement>(null);
  const near = useNearViewport(holder);
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let blobUrl: string | null = null;
    let generation = 0;
    const clear = () => { generation++; if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = null; setUrl(null); };
    const load = async () => {
      clear(); const version = generation; setFailed(false);
      const { data, error } = await supabase.storage.from('personal-profile-media').download(path);
      if (cancelled || version !== generation) return;
      if (error || !data) { setFailed(true); return; }
      blobUrl = URL.createObjectURL(data); setUrl(blobUrl);
    };
    void load();
    const focus = () => { if (document.hidden) clear(); else void load(); };
    document.addEventListener('visibilitychange', focus);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { cancelled = true; generation++; window.clearInterval(timer); document.removeEventListener('visibilitychange', focus); if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [path, viewer, near]);
  if (!url) return <div ref={holder} className="personal-empty" role="status">{failed ? 'Media unavailable' : 'Loading media…'}</div>;
  if (decodeFailed===url) return <div className="personal-empty" role="status">Media unavailable</div>;
  if (children && kind !== 'video') return <>{children(url, () => setDecodeFailed(url))}</>;
  return kind === 'video' ? <StorageVideo src={url} onError={()=>setDecodeFailed(url)} controls playsInline preload="metadata" aria-label={alt} className="pb-video" /> : <PersonalPhotoViewer key={url} src={url} onError={()=>setDecodeFailed(url)} alt={alt} post={post} />;
}