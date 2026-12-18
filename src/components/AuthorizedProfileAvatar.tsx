import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { AvatarLightbox } from './AvatarLightbox';
import { recentRead } from '@/lib/recentRead';

/** Profile-media bytes stay subject to the existing per-request viewer gate. */
export function AuthorizedProfileAvatar({ mediaId, viewerId, username, fallback, sizeClass = 'h-9 w-9', userId }: { userId?: string | null; mediaId: string; viewerId: string | undefined; username: string; fallback: string | null; sizeClass?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let blob: string | null = null;
    let version = 0;
    const clear = () => { if (blob) URL.revokeObjectURL(blob); blob = null; if (!cancelled) setUrl(null); };
    const load = async () => {
      const current = ++version;
      clear();
      try {
        // The same picture is drawn again on every page change; the permitted bytes are reused for under a minute
        // (the interval this component already rechecks at), per viewer, and never outlive a change of viewer.
        const bytes = await recentRead(`avatar:${viewerId ?? 'guest'}:${mediaId}`, 55_000, async () => {
          const { data } = await supabase.auth.getSession();
          const token = data.session?.access_token;
          const response = await fetch(`/api/personal-media/${mediaId}`, { cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : {} });
          if (!response.ok) throw new Error('not permitted');
          return response.blob();
        });
        if (cancelled || current !== version) return;
        blob = URL.createObjectURL(bytes); setUrl(blob);
      } catch { /* Keep the permitted fallback; never substitute a raw storage URL. */ }
    };
    const refresh = () => { if (document.hidden) { ++version; clear(); } else void load(); };
    void load();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => { cancelled = true; ++version; clear(); window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [mediaId, viewerId]);
  return <AvatarLightbox key={url ?? fallback ?? 'initials'} src={url ?? fallback} username={username} sizeClass={sizeClass} userId={userId} />;
}