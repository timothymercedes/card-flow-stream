import { useEffect, useState, type CSSProperties } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { wallpaperGalleryUrl, type PageWallpaper } from '@/lib/pageWallpaper';

/** Full-page photographic layer; uploaded bytes are re-authorized whenever the page is revisited or focused. */
export function WallpaperBackdrop({ design, ownerId, scope, draft = false, localSrc = null, refreshKey = 0 }: {
  design: PageWallpaper | null; ownerId: string; scope: 'personal' | 'store'; draft?: boolean;
  /** The picture the owner just uploaded on this device (editing preview only): shown at once, before anything is saved. */
  localSrc?: string | null;
  /** Changes when the draft was saved again, so the picture is read again. */
  refreshKey?: number;
}) {
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const sourceKey = design?.source.kind === 'upload' ? design.source.url : design?.source.id;
  useEffect(() => {
    if (!design?.enabled || design.source.kind !== 'upload' || localSrc) { setUploadedUrl(null); return; }
    let cancelled = false, objectUrl: string | null = null, generation = 0, controller: AbortController | null = null;
    const clear = () => { generation++; controller?.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = null; if (!cancelled) setUploadedUrl(null); };
    const load = async () => {
      const current = ++generation; controller?.abort(); controller = new AbortController();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      try {
        const response = await fetch(`/api/page-wallpaper?scope=${scope}&owner=${encodeURIComponent(ownerId)}${draft ? '&draft=1' : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store', signal: controller.signal });
        if (!response.ok) { if (!cancelled && current === generation) clear(); return; }
        const bytes = await response.blob();
        if (cancelled || current !== generation) return;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(bytes); setUploadedUrl(objectUrl);
      } catch { if (!cancelled && current === generation) setUploadedUrl(null); }
    };
    void load();
    const recheck = () => { if (document.hidden) clear(); else void load(); };
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { cancelled = true; clear(); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, [design?.enabled, sourceKey, ownerId, scope, draft, localSrc, refreshKey]);
  if (!design?.enabled) return null;
  const source = design.source.kind === 'gallery' ? wallpaperGalleryUrl(design.source.id) : localSrc ?? uploadedUrl;
  if (!source) return <div className="page-wallpaper page-wallpaper-fallback" aria-hidden />;
  const style: CSSProperties = {
    backgroundImage: `url("${source}")`,
    backgroundPosition: `${design.x}% ${design.y}%`,
    backgroundSize: design.fit === 'repeat' ? `${Math.max(240, Math.round(900 * 100 / design.zoom))}px auto` : design.fit,
    backgroundRepeat: design.fit === 'repeat' ? 'repeat' : 'no-repeat',
    filter: `brightness(${design.brightness}%) blur(${design.blur}px)`,
    opacity: design.opacity / 100,
    transform: design.fit === 'repeat' ? undefined : `scale(${design.zoom / 100})`,
  };
  return <div className={`page-wallpaper ${design.attachment === 'fixed' ? 'page-wallpaper-fixed' : ''}`} aria-hidden>
    <div className="page-wallpaper-photo" style={style} />
    <div className="page-wallpaper-dim" style={{ opacity: design.dimming / 100 }} />
  </div>;
}
