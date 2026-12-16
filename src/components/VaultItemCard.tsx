import { StorageImage } from '@/components/StorageMedia';
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Heart, HandCoins } from "lucide-react";
import { toast } from "sonner";
import { SaveItemButton } from "@/components/SaveItemButton";
import { setVaultHeart } from "@/lib/vaultPublic.functions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canShowOfferButton, vaultCategoryLabel, type PublicVaultItem } from "@/lib/vaultPublic";

type Props = { item: PublicVaultItem; viewerId: string | null; heartsOn: boolean; showOwner?: boolean; onOffer?: (item: PublicVaultItem) => void };

/** One Vault item as a visitor sees it: picture, name, condition and category. Never a value, cost or total. */
export function VaultItemCard({ item, viewerId, heartsOn, showOwner = true, onOffer }: Props) {
  const heart = useServerFn(setVaultHeart);
  const [hearts, setHearts] = useState(item.hearts ?? 0);
  const [hearted, setHearted] = useState(item.hearted);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const mine = viewerId === item.ownerId;

  async function toggle() {
    if (!viewerId) { toast.message("Sign in to heart items."); return; }
    setBusy(true);
    try {
      const r = await heart({ data: { cardId: item.id, on: !hearted } });
      if (r.ok) { setHearts(r.hearts); setHearted(r.hearted); } else toast.error(r.message);
    } catch { toast.error("That did not go through. Please try again."); }
    finally { setBusy(false); }
  }

  return (
    <article id={`vault-item-${item.id}`} data-testid="vault-item-card" className="pb-card flex min-w-0 flex-col overflow-hidden scroll-mt-24">
      <div className="relative aspect-[3/4] bg-muted">
        <button type="button" onClick={() => setOpen(true)} aria-label={`View ${item.name}`} data-testid="vault-item-open" className="absolute inset-0 block h-full w-full cursor-pointer">
          {item.imageUrl ? <StorageImage src={item.imageUrl} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-xs text-muted-foreground">No photo</span>}
        </button>
        {item.acceptsOffers && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-primary-foreground">Accepting offers</span>}
        {heartsOn && !mine && (
          <button type="button" onClick={toggle} disabled={busy} aria-pressed={hearted} aria-label={hearted ? `Remove heart from ${item.name}` : `Heart ${item.name}`}
            className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-1 text-[11px] font-bold shadow-sm disabled:opacity-60">
            <Heart className={`h-3.5 w-3.5 ${hearted ? "fill-live text-live" : ""}`} /><span className="tabular-nums">{hearts}</span>
          </button>
        )}
        {heartsOn && mine && <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-1 text-[11px] font-bold"><Heart className="h-3.5 w-3.5" /><span className="tabular-nums">{hearts}</span></span>}
        {!mine && viewerId && <SaveItemButton rail source="vault" itemId={item.id} className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-background/90 shadow-sm disabled:opacity-60" />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2.5">
        <h3 className="min-w-0 text-sm font-bold"><button type="button" onClick={() => setOpen(true)} className="block w-full truncate text-left underline-offset-2 hover:underline">{item.name}</button></h3>
        <p className="truncate text-[11px] text-muted-foreground">{[vaultCategoryLabel(item.category), item.grade ?? item.condition, item.set].filter(Boolean).join(" · ")}</p>
        {showOwner && item.ownerName && <Link to="/@{$username}" params={{ username: item.ownerName }} className="truncate text-[11px] font-semibold text-primary underline-offset-2 hover:underline">@{item.ownerName}</Link>}
        {item.askingCents != null && <p className="text-xs"><span className="text-muted-foreground">Asking </span><span className="font-bold">${(item.askingCents / 100).toFixed(2)}</span></p>}
        {canShowOfferButton(item, viewerId) && (item.listingId
          ? <Link to="/market/$id" params={{ id: item.listingId }} className="mt-auto inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"><HandCoins className="h-3.5 w-3.5" />Make an offer</Link>
          : onOffer
            ? <button type="button" onClick={() => onOffer(item)} className="mt-auto inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"><HandCoins className="h-3.5 w-3.5" />Make an offer</button>
            : <p className="mt-auto rounded-lg border border-dashed border-border px-2 py-1.5 text-center text-[11px] text-muted-foreground">Open to offers. Visit this member's profile to make one.</p>)}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="vault-item-details" className="max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{item.name}</DialogTitle>
            <DialogDescription>{[vaultCategoryLabel(item.category), item.grade ?? item.condition].filter(Boolean).join(" · ")}</DialogDescription>
          </DialogHeader>
          {item.imageUrl && <StorageImage src={item.imageUrl} alt={item.name} className="mx-auto max-h-[55dvh] w-auto max-w-full rounded-lg object-contain" />}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
            {([["Category", vaultCategoryLabel(item.category)], ["Condition", item.condition], ["Grade", item.grade], ["Set or series", item.set], ["Number", item.number], ["Year", item.year], ["Rarity", item.rarity]] as const)
              .filter(([, v]) => !!v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words font-semibold">{v}</dd></div>)}
          </dl>
          {item.description && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{item.description}</p>}
          {item.askingCents != null && <p className="text-sm"><span className="text-muted-foreground">Asking </span><span className="font-bold">${(item.askingCents / 100).toFixed(2)}</span></p>}
          <div className="flex flex-wrap gap-2">
            {item.ownerName && <Link to="/@{$username}" params={{ username: item.ownerName }} className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-bold">@{item.ownerName}</Link>}
            {item.listingId && <Link to="/market/$id" params={{ id: item.listingId }} className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground">View listing</Link>}
            {!item.listingId && onOffer && canShowOfferButton(item, viewerId) && <button type="button" onClick={() => { setOpen(false); onOffer(item); }} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground"><HandCoins className="h-4 w-4" />Make an offer</button>}
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}
