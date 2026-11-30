import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useAuthGate } from '@/hooks/useAuthGate';
import { Button } from '@/components/ui/button';
import { getFavoriteIds, setListingFavorite } from '@/lib/listingFavorites.functions';

export function ListingFavoriteButton({ listingId }: { listingId: string }) {
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const get = useServerFn(getFavoriteIds), set = useServerFn(setListingFavorite);
  const client = useQueryClient();
  const key = ['listing-favorites', user?.id];
  const q = useQuery({ queryKey: key, queryFn: () => get(), enabled: !!user, staleTime: 30_000, retry: false });
  const [busy, setBusy] = useState(false);
  const saved = !!q.data?.includes(listingId);
  return <Button variant="secondary" size="icon" className={`size-9 shrink-0 shadow-sm ${saved ? 'text-primary' : 'text-muted-foreground'}`} aria-label={saved ? 'Remove from favorites' : 'Save to favorites'} aria-pressed={saved} title={saved ? 'Remove from favorites' : 'Save to favorites'} disabled={busy || !!user && q.isPending} onClick={async e => {
    e.preventDefault(); e.stopPropagation();
    if (!requireAuth('save favorites') || !user) return;
    if (q.isError) { void q.refetch(); toast.error('Favorites could not load. Please retry.'); return; }
    setBusy(true);
    try { await set({ data: { id: listingId, saved: !saved } }); await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ['saved-listings', user.id] })]); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Favorite could not be saved.'); }
    finally { setBusy(false); }
  }}><Heart className={`size-4 ${saved ? 'fill-current' : ''}`} /></Button>;
}