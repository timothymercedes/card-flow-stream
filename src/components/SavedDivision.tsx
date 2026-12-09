import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bookmark, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TimeAgo } from "@/components/PageKit";
import { useSavedItems } from "@/hooks/useSavedItems";
import type { SavedItemSource } from "@/lib/accountSync";
import { supabase } from "@/integrations/supabase/client";
import { getBazaarShoppingProducts } from "@/lib/bazaarShopping.functions";
import { getSavedVaultItems } from "@/lib/vaultPublic.functions";
import { SAVE_BUTTON_SOURCES, savedIds, savedItemLink } from "@/lib/savedItems";
import { useAuth } from '@/hooks/useAuth';
import { useSavedCollections } from '@/hooks/useSavedCollections';
import { savedItemKey, toggleSavedCollectionItem } from '@/lib/savedCenter';
import { SavedCollectionPicker } from './SavedCollectionPicker';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How many items the member saved in one division; a dash while unknown, never a made-up zero. */
export function SavedDivisionCount({ source }: { source: SavedItemSource }) {
  const { t } = useTranslation();
  const { status, items } = useSavedItems();
  if (status !== "on" || !SAVE_BUTTON_SOURCES.includes(source)) return <>{t("saved.notYet")}</>;
  return <>{t("saved.count", { count: items.filter((r) => r.source === source).length })}</>;
}

/**
 * One division's private bookmarks. Names and pictures come from the division's own public read, and
 * every item opens on its own page, so a bookmark never shows content the member may no longer see.
 */
export function SavedDivision({ source, label, fallback }: { source: SavedItemSource; label: string; fallback: ReactNode }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { collections, setCollections, ready } = useSavedCollections(user?.id ?? null);
  const { status, items, toggle } = useSavedItems();
  const rows = savedIds(items, source);
  const loadProducts = useServerFn(getBazaarShoppingProducts);
  const productIds = source === "bazaar" ? rows.map((r) => r.item_id).filter((id) => UUID.test(id)).slice(0, 100) : [];
  const products = useQuery({
    queryKey: ["saved-bazaar-products", productIds.join(",")], enabled: status === "on" && productIds.length > 0, retry: false, staleTime: 60_000,
    queryFn: () => loadProducts({ data: { ids: productIds } }),
  });

  const loadVault = useServerFn(getSavedVaultItems);
  const plainIds = rows.map((r) => r.item_id).filter((id) => UUID.test(id)).slice(0, 100);
  const vaultIds = source === "vault" || source === "trade" ? plainIds : [];
  const vault = useQuery({
    queryKey: ["saved-vault-items", vaultIds.join(",")], enabled: status === "on" && vaultIds.length > 0, retry: false, staleTime: 60_000,
    queryFn: () => loadVault({ data: { ids: vaultIds } }),
  });
  const hubIds = source === "hub" ? plainIds : [];
  const hub = useQuery({
    queryKey: ["saved-hub-products", hubIds.join(",")], enabled: status === "on" && hubIds.length > 0, retry: false, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("listings").select("id,title,image_url").in("id", hubIds).eq("channel", "pb_store").eq("visibility", "public");
      if (error) throw new Error("unavailable");
      return data ?? [];
    },
  });

  if (status === "checking") return <p role="status" className="pb-panel mt-5 p-8 text-center text-sm text-muted-foreground">{t("saved.loading")}</p>;
  if (status === "error") return <p role="alert" className="pb-panel mt-5 p-8 text-center text-sm font-semibold">{t("saved.loadFailed")}</p>;
  if (status === "off" || !SAVE_BUTTON_SOURCES.includes(source)) return <>{fallback}</>;
  if (rows.length === 0) return (
    <section className="mt-5 rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
      <Bookmark className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-bold">{label}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">{t("saved.empty")}</p>
    </section>
  );

  async function remove(itemId: string) {
    const outcome = await toggle(source, itemId);
    if (outcome === "removed") toast.success(t("saved.removed")); else toast.error(t("saved.failed"));
  }

  return (
    <section className="mt-5" aria-label={label}>
      <p className="mb-3 text-xs text-muted-foreground">{t("saved.private")}</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => {
          const product = source === "bazaar" ? products.data?.find((p) => p.id === row.item_id) : undefined;
          const card = vault.data?.find((v) => v.id === row.item_id);
          const hubItem = hub.data?.find((h) => h.id === row.item_id);
          const gone = (source === "bazaar" && products.isSuccess && !product)
            || (source === "hub" && hub.isSuccess && !hubItem)
            || (source === "vault" && vault.isSuccess && !card)
            || (source === "trade" && vault.isSuccess && !card?.openForTrade);
          const link = savedItemLink(source, row.item_id, card ? { id: card.ownerId, username: card.ownerName } : undefined);
          const image = product?.images[0] ?? card?.imageUrl ?? hubItem?.image_url;
          const name = product?.title ?? hubItem?.title ?? (card?.name || undefined);
          return (
            <li key={row.item_id} data-testid="saved-division-item" className="pb-card flex min-w-0 gap-3 p-3">
              {image && <img src={image} alt="" loading="lazy" decoding="async" className="size-16 shrink-0 rounded-md bg-muted object-contain" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{name ?? (gone ? t("saved.gone") : t(`saved.item.${source}`))}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{t("saved.savedWhen")} <TimeAgo iso={row.created_at} /></p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {link && !gone && <Button asChild size="sm" variant="outline"><Link to={link.to as never} params={(link.params ?? {}) as never} search={(link.search ?? {}) as never} {...(link.hash ? { hash: link.hash } : {})}>{t("saved.open")}</Link></Button>}
                  <Button size="sm" variant="ghost" onClick={() => void remove(row.item_id)} aria-label={t("saved.remove")}><Trash2 className="size-4" aria-hidden="true" />{t("saved.removeShort")}</Button>
                </div>
                <SavedCollectionPicker itemKey={savedItemKey(source, row.item_id)} label={name ?? t(`saved.item.${source}`)} collections={collections} ready={ready} onToggle={(id, key) => setCollections(current => toggleSavedCollectionItem(current, id, key))} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
