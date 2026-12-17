import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Archive, History, Pencil, Settings2, Undo2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { canManagePbStore, getPbStoreProductHistory, listManagedPbStoreProducts, setPbStoreProductArchived } from '@/lib/pbStore.functions';
import { PB_STORE_OTHER_STAFF, type ManagedPbStoreProduct } from '@/lib/pbStore';
import { AddPbStoreProductDialog } from '@/components/AddPbStoreProductDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const ACTION_LABEL: Record<string, string> = { pb_store_product_edit: 'Edited', pb_store_product_archive: 'Archived', pb_store_product_restore: 'Put back in store' };

/** Owner/admin management of PB Store products: edit, archive (never delete), restore and retained history. */
export function PbStoreProductManager() {
  const { user } = useAuth();
  const check = useServerFn(canManagePbStore);
  const permission = useQuery({ queryKey: ['pb-store-can-manage', user?.id], queryFn: () => check(), enabled: !!user, retry: false, staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [user?.id]);
  if (!user || !permission.data?.allowed) return null;
  return <>
    <Button variant="outline" size="sm" className="my-4" onClick={() => setOpen(true)}><Settings2 />Manage products</Button>
    {open && <ManagerDialog key={user.id} userId={user.id} onClose={() => setOpen(false)} />}
  </>;
}

function ManagerDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const list = useServerFn(listManagedPbStoreProducts);
  const archive = useServerFn(setPbStoreProductArchived);
  const products = useQuery({ queryKey: ['pb-store-managed', userId], queryFn: () => list() });
  const [editing, setEditing] = useState<ManagedPbStoreProduct | null>(null);
  const [confirming, setConfirming] = useState<ManagedPbStoreProduct | null>(null);
  const [history, setHistory] = useState<ManagedPbStoreProduct | null>(null);
  const change = useMutation({
    mutationFn: (v: { id: string; archived: boolean }) => archive({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.archived ? 'Product archived. Shoppers no longer see it.' : 'Product is back in the store.');
      setConfirming(null);
      qc.invalidateQueries({ queryKey: ['pb-store-managed'] });
      qc.invalidateQueries({ queryKey: ['pb-store-products'] });
      qc.invalidateQueries({ queryKey: ['pb-store-history'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "The product couldn't be changed."),
  });
  return <>
    <Dialog open onOpenChange={(v) => { if (!v && !change.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Manage PB Store products</DialogTitle><DialogDescription>Edit details, price, stock and photos, or archive a product. Archived products stay on record with their orders and history; shoppers only see current products.</DialogDescription></DialogHeader>
        {products.isLoading && <p className="py-6 text-sm text-muted-foreground" role="status">Loading products…</p>}
        {products.isError && <div className="py-6" role="alert"><p className="text-sm font-semibold">Products couldn’t load.</p><Button size="sm" variant="outline" className="mt-2" onClick={() => products.refetch()}>Try again</Button></div>}
        {products.data && !products.data.length && <p className="py-6 text-sm text-muted-foreground">No PB Store products yet.</p>}
        <div className="divide-y divide-border">{(products.data ?? []).map((p) => (
          <article key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
            <div className="min-w-0">
              <h3 className="break-words font-semibold">{p.title}</h3>
              <p className="text-sm text-muted-foreground">${p.price.toFixed(2)} · {Math.max(0, p.quantity - p.soldCount)} in stock · {p.soldCount} sold · {p.closed ? 'Closed' : p.archived ? 'Archived' : 'In store'}</p>
              {!p.canEdit && <p className="mt-1 text-xs text-muted-foreground">{PB_STORE_OTHER_STAFF}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="icon" variant="outline" aria-label={`History of ${p.title}`} title="Change history" onClick={() => setHistory(p)}><History /></Button>
              {p.canEdit && !p.closed && <Button size="icon" variant="outline" aria-label={`Edit ${p.title}`} title="Edit product" onClick={() => setEditing(p)}><Pencil /></Button>}
              {p.canEdit && !p.archived && <Button size="icon" variant="outline" aria-label={`Archive ${p.title}`} title="Archive product" onClick={() => setConfirming(p)}><Archive /></Button>}
              {p.canEdit && p.archived && !p.closed && <Button size="icon" variant="outline" aria-label={`Put ${p.title} back in store`} title="Put back in store" disabled={change.isPending} onClick={() => change.mutate({ id: p.id, archived: false })}><Undo2 /></Button>}
            </div>
          </article>
        ))}</div>
        {confirming && <div className="border-t border-border pt-4" role="alertdialog" aria-label="Archive product">
          <p className="mb-3 text-sm">Archive “{confirming.title}”? Shoppers will no longer see or buy it. Existing orders and the product record are kept, and you can put it back later.</p>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={change.isPending} onClick={() => setConfirming(null)}>Cancel</Button><Button variant="destructive" disabled={change.isPending} onClick={() => change.mutate({ id: confirming.id, archived: true })}>{change.isPending ? 'Archiving…' : 'Archive product'}</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
    {editing && <AddPbStoreProductDialog key={editing.id} open editing={editing} onOpenChange={(v) => { if (!v) setEditing(null); }} />}
    {history && <HistoryDialog product={history} onClose={() => setHistory(null)} />}
  </>;
}

function HistoryDialog({ product, onClose }: { product: ManagedPbStoreProduct; onClose: () => void }) {
  const load = useServerFn(getPbStoreProductHistory);
  const q = useQuery({ queryKey: ['pb-store-history', product.id], queryFn: () => load({ data: { id: product.id } }) });
  return <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>Change history</DialogTitle><DialogDescription>{product.title} · visible to the owner and administrators only.</DialogDescription></DialogHeader>
      {q.isLoading && <p className="text-sm text-muted-foreground" role="status">Loading history…</p>}
      {q.isError && <p className="text-sm text-destructive" role="alert">History couldn’t be loaded.</p>}
      {q.data && !q.data.length && <p className="text-sm text-muted-foreground">No changes recorded since this product was published.</p>}
      <ol className="divide-y divide-border">{(q.data ?? []).map((h) => (
        <li key={h.id} className="py-3 text-sm">
          <p className="font-semibold">{ACTION_LABEL[h.action] ?? h.action} <span className="font-normal text-muted-foreground">· {new Date(h.at).toLocaleString()} · {h.byYou ? 'by you' : 'by another staff member'}</span></p>
          {!!h.changed.length && <p className="mt-1 text-muted-foreground">Changed: {h.changed.map((f) => f.replace(/_/g, ' ')).join(', ')}</p>}
        </li>
      ))}</ol>
    </DialogContent>
  </Dialog>;
}
