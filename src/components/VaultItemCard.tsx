import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Heart, HandCoins } from "lucide-react";
import { toast } from "sonner";
import { SaveItemButton } from "@/components/SaveItemButton";
import { setVaultHeart } from "@/lib/vaultPublic.functions";
import { canShowOfferButton, vaultCategoryLabel, type PublicVaultItem } from "@/lib/vaultPublic";

type Props = { item: PublicVaultItem; viewerId: string | null; heartsOn: boolean; showOwner?: boolean; onOffer?: (item: PublicVaultItem) => void };

/** One Vault item as a visitor sees it: picture, name, condition and category. Never a value, cost or total. */
export function VaultItemCard({ item, viewerId, heartsOn, showOwner = true, onOffer }: Props) {
  const heart = useServerFn(setVaultHeart);
  const [hearts, setHearts] = useState(item.hearts ?? 0);
  const [hearted, setHearted] = useState(item.hearted);
  const [busy, setBusy] = useState(false);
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
        {item.imageUrl ? <img src={item.imageUrl} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-xs text-muted-foreground">No photo</div>}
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
        <h3 className="truncate text-sm font-bold">{item.name}</h3>
        <p className="truncate text-[11px] text-muted-foreground">{[vaultCategoryLabel(item.category), item.grade ?? item.condition, item.set].filter(Boolean).join(" · ")}</p>
        {showOwner && item.ownerName && <Link to="/@{$username}" params={{ username: item.ownerName }} className="truncate text-[11px] font-semibold text-primary underline-offset-2 hover:underline">@{item.ownerName}</Link>}
        {item.askingCents != null && <p className="text-xs"><span className="text-muted-foreground">Asking </span><span className="font-bold">${(item.askingCents / 100).toFixed(2)}</span></p>}
        {canShowOfferButton(item, viewerId) && (item.listingId
          ? <Link to="/market/$id" params={{ id: item.listingId }} className="mt-auto inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"><HandCoins className="h-3.5 w-3.5" />Make an offer</Link>
          : onOffer
            ? <button type="button" onClick={() => onOffer(item)} className="mt-auto inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground"><HandCoins className="h-3.5 w-3.5" />Make an offer</button>
            : <p className="mt-auto rounded-lg border border-dashed border-border px-2 py-1.5 text-center text-[11px] text-muted-foreground">Open to offers. Visit this member's profile to make one.</p>)}
      </div>
    </article>
  );
}
