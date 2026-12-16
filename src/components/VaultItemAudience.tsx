import { StorageImage } from '@/components/StorageMedia';
import { useCallback, useEffect, useState } from "react";
import { Globe, Lock, UserCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { ITEM_AUDIENCES, hiddenItemCount, itemAudienceOf, type ItemAudience } from "@/lib/vaultItemAudience";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Item = { id: string; name: string; image_url: string | null; visibility: ItemAudience };
const LABEL: Record<ItemAudience, string> = { private: "Only me", friends: "Friends", followers: "Followers", public: "Public (follows your Vault)" };
const ICON = { private: Lock, friends: UserCheck, followers: Users, public: Globe } as const;

/**
 * The owner's own control for who sees each Vault item. An item is shown to someone only when both the
 * Vault setting and the item's own setting allow it; this never changes either rule, it only lets the
 * owner choose the item's setting. Only the signed-in owner's own items are read or changed.
 */
export function VaultItemAudience({ userId, vaultAudience }: { userId: string; vaultAudience: string }) {
  useTxLanguage();
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<ItemAudience>("public");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<string[] | null>(null);
  /** Making anything Public always asks first; every other choice saves straight away. */
  const choose = (ids: string[], audience: ItemAudience) => { if (audience === "public") setAsk(ids); else void save(ids, audience); };

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from("vault_cards").select("id,name,image_url,visibility").eq("user_id", userId).eq("is_sold", false).order("created_at", { ascending: false }).limit(500);
    if (error) { setFailed(true); return; }
    setItems((data ?? []).map((r) => ({ id: r.id, name: r.name, image_url: r.image_url, visibility: itemAudienceOf(r.visibility) })));
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function save(ids: string[], audience: ItemAudience) {
    if (!items || !ids.length || busy) return;
    const before = items;
    setBusy(true);
    setItems(items.map((i) => (ids.includes(i.id) ? { ...i, visibility: audience } : i)));
    const { data, error } = await supabase.from("vault_cards").update({ visibility: audience } as never).in("id", ids).eq("user_id", userId).select("id");
    setBusy(false);
    if (error || (data ?? []).length !== ids.length) {
      setItems(before);
      toast.error(tx("That could not be saved. Please try again."));
      void load();
      return;
    }
    toast.success(tx("Saved"));
  }

  if (failed) return <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2 text-xs"><span>{tx("Your items could not be loaded.")}</span><Button size="sm" variant="outline" onClick={() => void load()}>{tx("Try again")}</Button></div>;
  if (!items || items.length === 0) return null;
  const hidden = hiddenItemCount(vaultAudience, items);
  const allSelected = selected.length === items.length;

  return (
    <div data-testid="vault-item-audience" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2 shadow-[var(--shadow-card)]">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">{tx("Each item has its own setting too")}</p>
        <p className="text-[11px] text-muted-foreground">
          {itemAudienceOf(vaultAudience) === "private"
            ? tx("Your Vault is set to Only me, so no item is shown to anyone until you change the setting above.")
            : hidden > 0
              ? tx("{{count}} of {{total}} items are set to Only me, so nobody else can see them.", { count: hidden, total: items.length })
              : tx("People see an item only when both your Vault setting and the item's own setting allow it.")}
        </p>
      </div>
      {itemAudienceOf(vaultAudience) !== "private" && hidden > 0 && <Button size="sm" className="shrink-0" data-testid="vault-show-all" disabled={busy} onClick={() => choose(items.filter((i) => i.visibility === "private").map((i) => i.id), "public")}>{tx("Show all {{count}} items", { count: hidden })}</Button>}
      <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>{tx("Select items")}</Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85dvh] max-w-lg flex-col">
          <DialogHeader>
            <DialogTitle>{tx("Who sees each item")}</DialogTitle>
            <DialogDescription>{tx("People see an item only when both your Vault setting and the item's own setting allow it.")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 p-2 text-xs">
            <label className="flex min-h-9 items-center gap-2 font-semibold">
              <Checkbox checked={allSelected} onCheckedChange={(v) => setSelected(v === true ? items.map((i) => i.id) : [])} />
              {tx("Select all")}
            </label>
            <span className="text-muted-foreground" aria-live="polite">{tx("{{count}} selected", { count: selected.length })}</span>
            <label className="ml-auto flex items-center gap-2">
              <span>{tx("Set selected items to")}</span>
              <select value={bulk} onChange={(e) => setBulk(itemAudienceOf(e.target.value))} className="h-9 rounded-md border border-input bg-background px-2 text-xs">
                {ITEM_AUDIENCES.map((a) => <option key={a} value={a}>{tx(LABEL[a])}</option>)}
              </select>
            </label>
            <Button size="sm" disabled={busy || selected.length === 0} onClick={() => choose(selected, bulk)}>{tx("Apply")}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2" data-testid="vault-bulk-actions">
            <Button size="sm" disabled={busy || selected.length === 0} onClick={() => choose(selected, "public")}><Globe className="h-3.5 w-3.5" />{tx("Make Public")}</Button>
            <Button size="sm" variant="secondary" disabled={busy || selected.length === 0} onClick={() => choose(selected, "private")}><Lock className="h-3.5 w-3.5" />{tx("Make Private")}</Button>
            <Button size="sm" variant="ghost" disabled={selected.length === 0} onClick={() => setSelected([])}>{tx("Deselect all")}</Button>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { setSelected([]); setOpen(false); }}>{tx("Cancel")}</Button>
          </div>
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {items.map((i) => {
              const Icon = ICON[i.visibility];
              return (
                <li key={i.id} className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border/60 p-2">
                  <Checkbox checked={selected.includes(i.id)} aria-label={i.name} onCheckedChange={(v) => setSelected((s) => (v === true ? [...s.filter((x) => x !== i.id), i.id] : s.filter((x) => x !== i.id)))} />
                  {i.image_url ? <StorageImage src={i.image_url} alt="" loading="lazy" decoding="async" className="h-12 w-9 rounded object-cover" /> : <span className="h-12 w-9 rounded bg-muted" />}
                  <span className="flex min-w-0 items-center gap-1.5 text-sm"><Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{i.name}</span></span>
                  <select aria-label={tx("Who sees {{name}}", { name: i.name })} disabled={busy} value={i.visibility} onChange={(e) => choose([i.id], itemAudienceOf(e.target.value))} className="h-9 rounded-md border border-input bg-background px-2 text-xs">
                    {ITEM_AUDIENCES.map((a) => <option key={a} value={a}>{tx(LABEL[a])}</option>)}
                  </select>
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-muted-foreground">{tx("Items you make Public can also be announced in the Community feed, depending on your Community activity settings.")}</p>
        </DialogContent>
      </Dialog>
      <AlertDialog open={ask !== null} onOpenChange={(v) => { if (!v) setAsk(null); }}>
        <AlertDialogContent data-testid="vault-public-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("Make Public")}?</AlertDialogTitle>
            <AlertDialogDescription><span className="mb-1 block font-semibold text-foreground">{tx("{{count}} selected", { count: ask?.length ?? 0 })}</span>{tx("While your Vault is set to Public, anyone can see these items, including people who are not signed in. You can change this back at any time.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const ids = ask ?? []; setAsk(null); void save(ids, "public"); }}>{tx("Make Public")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
