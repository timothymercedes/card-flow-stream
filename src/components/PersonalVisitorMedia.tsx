import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { PersonalPhotoViewer } from './PersonalPhotoViewer';

/** Media fetched through the server authorization route only. */
export function PersonalVisitorMedia({ id, kind, viewer }: { id: string; kind: string; viewer: string | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let blob: string | null = null; let cancelled = false; let generation = 0;
    const clear = () => { if (blob) URL.revokeObjectURL(blob); blob = null; if (!cancelled) setUrl(null); };
    clear(); setUnavailable(false);
    const reload = async () => {
      const current = ++generation;
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/personal-media/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
        if (cancelled || current !== generation) return;
        if (!res.ok) { clear(); setUnavailable(true); return; }
        const bytes = await res.blob();
        if (cancelled || current !== generation) return;
        clear(); blob = URL.createObjectURL(bytes); setUrl(blob); setUnavailable(false);
      } catch { if (!cancelled && current === generation) { clear(); setUnavailable(true); } }
    };
    const recheck = () => { if (document.hidden) { ++generation; clear(); } else void reload(); };
    void reload();
    const timer = window.setInterval(recheck, 60_000);
    window.addEventListener('focus', recheck); document.addEventListener('visibilitychange', recheck);
    return () => { cancelled = true; ++generation; clear(); window.clearInterval(timer); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, [id, viewer]);
  if (!url) return <div className="personal-empty" role="status">{unavailable ? 'Media unavailable' : 'Loading media…'}</div>;
  return kind === 'video' ? <video src={url} controls playsInline preload="metadata" className="w-full" aria-label="Post video" /> : <PersonalPhotoViewer key={url} src={url} alt="Profile photograph" />;
}
