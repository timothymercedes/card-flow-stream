import { StorageImage } from '@/components/StorageMedia';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowLeftRight, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { tradeItemAttributes } from '@/lib/tradeItemPresentation';

export type StoreTradeItem = { id: string; name: string; image: string | null; category: string | null; condition: string | null; description: string | null; details: Record<string, unknown> | null; listingId: string | null; vaultId: string | null; available: boolean };
export function StorefrontTradeItem({ item, ownerId, ownerName, viewerId }: { item: StoreTradeItem; ownerId: string; ownerName: string; viewerId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const mine = ownerId === viewerId;
  const action = item.available && !mine && (viewerId
    ? <Button asChild className="min-h-11"><Link to="/trades" search={{ to: ownerId, ...(item.vaultId ? { card: item.vaultId } : {}) }}><ArrowLeftRight />Propose trade</Link></Button>
    : <Button asChild variant="outline" className="min-h-11"><Link to="/auth" search={{ returnTo: `/seller/${ownerName}` }}>Sign in to trade</Link></Button>);
  return <article className="pb-card flex min-w-0 flex-col overflow-hidden" data-testid="store-trade-item">
    <Button variant="ghost" className="aspect-square h-auto w-full rounded-none bg-muted p-0" onClick={() => setOpen(true)} aria-label={`View ${item.name}`}>
      {item.image ? <StorageImage src={item.image} alt={item.name} loading="lazy" className="h-full w-full object-contain" /> : <Package className="size-10 text-muted-foreground" />}
    </Button>
    <div className="flex flex-1 flex-col gap-2 p-3">
      <Button variant="link" className="h-auto justify-start whitespace-normal p-0 text-left text-sm" onClick={() => setOpen(true)}>{item.name}</Button>
      <p className="text-xs text-muted-foreground">{[item.category, item.condition].filter(Boolean).join(' · ')}</p>
      <p className="text-xs font-semibold text-primary">{item.available ? 'Open to trade' : 'Unavailable for trade'}</p>
      <div className="mt-auto">{mine ? <Button asChild variant="outline"><Link to={item.vaultId ? '/vault' : '/my-listings'}>Manage item</Link></Button> : action}</div>
    </div>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="store-trade-details">
      <DialogHeader><DialogTitle>{item.name}</DialogTitle><DialogDescription>{item.category ?? 'Merchandise'} · {item.available ? 'Open to trade' : 'Unavailable for trade'}</DialogDescription></DialogHeader>
      {item.image && <StorageImage src={item.image} alt={item.name} className="mx-auto max-h-[40dvh] max-w-full object-contain" />}
      <Link to="/@{$username}" params={{ username: ownerName }} className="font-semibold text-primary">@{ownerName}</Link>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">{tradeItemAttributes(item.category, item.details, item.condition).map(a => <div key={a.label} className="contents"><dt className="text-muted-foreground">{a.label}</dt><dd className="break-words">{a.value}</dd></div>)}</dl>
      {item.description && <p className="whitespace-pre-wrap break-words text-sm">{item.description}</p>}
      <div className="flex flex-wrap gap-2">{action}{item.listingId && <Button asChild variant="outline"><Link to="/market/$id" params={{ id: item.listingId }}>View exact listing</Link></Button>}</div>
    </DialogContent></Dialog>
  </article>;
}