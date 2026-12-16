import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { StorageImage } from '@/components/StorageMedia';
import { LivePlayer } from '@/components/LivePlayer';
import { fetchSellerBasics } from '@/lib/sellerBasics';
import { getProfileLook } from '@/lib/profileLook.functions';
import { brandLogo } from '@/lib/brand';

// At most two silent previews play at once on a page, so a row of shows never drains a phone's battery or data.
const MAX_PREVIEWS = 2;
let activePreviews = 0;

function previewsAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  const connection = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g') return false;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The picture on a live show card, wherever a card appears. In order: a silent live preview when the device
 * allows it, the show's cover, the store logo, the host's profile picture, and finally the PullBid Live mark
 * with the show's title. A card is never blank.
 */
export function LiveShowCover({ sellerId, cover, title, hlsUrl, preview = false, eager = false, className = 'h-full w-full object-cover' }: {
  sellerId: string; cover: string | null | undefined; title: string;
  /** Public playback address; pass it only for shows that are live right now. */
  hlsUrl?: string | null | undefined; preview?: boolean; eager?: boolean; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [coverFailed, setCoverFailed] = useState(false);
  const [failed, setFailed] = useState<Record<string, true>>({});
  const [playing, setPlaying] = useState(false);
  const [previewOn, setPreviewOn] = useState(false);
  const look = useServerFn(getProfileLook);
  const needFallback = !cover || coverFailed;
  const host = useQuery({ queryKey: ['live-cover-host', sellerId], enabled: needFallback && !!sellerId, staleTime: 5 * 60_000, queryFn: async () => {
    const [basics, branding] = await Promise.allSettled([fetchSellerBasics(sellerId), look({ data: { userId: sellerId } })]);
    return { logo: branding.status === 'fulfilled' ? (branding.value as { store_logo_url?: string | null } | null)?.store_logo_url ?? null : null, avatar: basics.status === 'fulfilled' ? basics.value?.avatar_url ?? null : null };
  } });

  useEffect(() => {
    if (!preview || !hlsUrl || !box.current || !previewsAllowed()) return;
    let holding = false;
    const release = () => { if (holding) { holding = false; activePreviews -= 1; } setPreviewOn(false); setPlaying(false); };
    const consider = (visible: boolean) => {
      if (visible && document.visibilityState === 'visible') { if (!holding && activePreviews < MAX_PREVIEWS) { holding = true; activePreviews += 1; setPreviewOn(true); } }
      else release();
    };
    let inView = false;
    const observer = new IntersectionObserver((entries) => { inView = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6); consider(inView); }, { threshold: [0, 0.6] });
    observer.observe(box.current);
    const onVisibility = () => consider(inView);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', onVisibility); release(); };
  }, [preview, hlsUrl]);

  const still = !needFallback ? cover ?? null : host.data?.logo && !failed['logo'] ? host.data.logo : host.data?.avatar && !failed['avatar'] ? host.data.avatar : null;
  const stillKind = !needFallback ? 'cover' : host.data?.logo && !failed['logo'] ? 'logo' : 'avatar';
  return <div ref={box} className="relative h-full w-full overflow-hidden bg-muted">
    {still
      ? <StorageImage src={still} alt={title} loading={eager ? 'eager' : 'lazy'} decoding="async" className={className}
          onError={() => (stillKind === 'cover' ? setCoverFailed(true) : setFailed((f) => ({ ...f, [stillKind]: true })))} />
      : <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-linear-to-br from-primary/25 via-card to-accent p-3 text-center">
          <img src={brandLogo} alt="" loading="lazy" className="h-12 w-12 rounded-xl object-contain" />
          <span className="line-clamp-2 text-xs font-semibold text-foreground/80">{title}</span>
        </div>}
    {previewOn && hlsUrl && <div className={`absolute inset-0 transition-opacity duration-300 ${playing ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true">
      <LivePlayer hlsUrl={hlsUrl} preview muted className="h-full w-full object-cover" onStatus={(status) => setPlaying(status === 'live')} />
    </div>}
  </div>;
}
