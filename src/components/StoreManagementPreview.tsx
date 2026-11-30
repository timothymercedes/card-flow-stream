import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Pencil, Plus, Settings2, Trash2, Undo2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { canManagePbStore } from '@/lib/pbStore.functions';
import { personalPreviewEnabled } from '@/lib/personalProfilePreview';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type StorePreviewProduct = { id: string; title: string; description?: string | null; image_url: string | null; buy_now_price: number | null; price: number | null; quantity: number | null };
type Draft = { id: string; title: string; description: string; price: string; quantity: string; visibility: 'public' | 'private'; deleted: boolean };
function fromProduct(p: StorePreviewProduct): Draft {
  return { id: p.id, title: p.title, description: p.description ?? '', price: String(p.buy_now_price ?? p.price ?? ''), quantity: String(p.quantity ?? 1), visibility: 'public', deleted: false };
}

/** Transient owner review only: no write, upload, financial or retention adapter. */
export function StoreManagementPreview({ products }: { products: StorePreviewProduct[] }) {
  const { user } = useAuth();
  const check = useServerFn(canManagePbStore);
  const permission = useQuery({ queryKey: ['pb-store-can-manage', user?.id], queryFn: () => check(), enabled: !!user, retry: false, staleTime: 60_000 });
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { setPreview(personalPreviewEnabled(import.meta.env.DEV, window.location.hostname)); }, []);
  useEffect(() => { setOpen(false); }, [user?.id]);
  if (!preview || !user || !permission.data?.allowed) return null;
  return <>
    <Button variant="outline" size="sm" className="my-4" onClick={() => setOpen(true)}><Settings2 />Manage products · Preview</Button>
    {open && <ManagementDialog key={user.id} products={products} onClose={() => setOpen(false)} />}
  </>;
}

function ManagementDialog({ products, onClose }: { products: StorePreviewProduct[]; onClose: () => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => products.map(fromProduct));
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!editing.title.trim() || !Number.isFinite(Number(editing.price)) || Number(editing.price) <= 0 || !Number.isInteger(Number(editing.quantity)) || Number(editing.quantity) < 1) {
      setError('Enter a name, a price above $0 and a whole quantity of at least 1.'); return;
    }
    const next = { ...editing, title: editing.title.trim() };
    setDrafts(rows => rows.some(row => row.id === next.id) ? rows.map(row => row.id === next.id ? next : row) : [...rows, next]);
    setEditing(null); setError(''); setNotice('Preview updated only. The store is unchanged.');
  }
  return <Dialog open onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Manage PB Store products</DialogTitle><DialogDescription>Preview only · Changes disappear when this window closes. Nothing is published or deleted from your store.</DialogDescription></DialogHeader>
      <p className="border-l-2 border-border pl-3 text-sm text-muted-foreground">Protected edit and deletion history is not active yet. Live changes remain unavailable until approved.</p>
      {notice && <p className="text-sm text-muted-foreground" role="status">{notice}</p>}
      {editing ? <form onSubmit={save} className="space-y-4">
        <div><Label htmlFor="store-preview-name">Product name</Label><Input id="store-preview-name" value={editing.title} maxLength={140} onChange={e => setEditing({ ...editing, title: e.target.value })} /></div>
        <div><Label htmlFor="store-preview-description">Description</Label><Textarea id="store-preview-description" value={editing.description} maxLength={4000} onChange={e => setEditing({ ...editing, description: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3"><div><Label htmlFor="store-preview-price">Price ($)</Label><Input id="store-preview-price" type="number" min="0.01" step="0.01" value={editing.price} onChange={e => setEditing({ ...editing, price: e.target.value })} /></div><div><Label htmlFor="store-preview-stock">Quantity</Label><Input id="store-preview-stock" type="number" min="1" step="1" value={editing.quantity} onChange={e => setEditing({ ...editing, quantity: e.target.value })} /></div></div>
        <div><Label>Store visibility</Label><Select value={editing.visibility} onValueChange={value => setEditing({ ...editing, visibility: value === 'private' ? 'private' : 'public' })}><SelectTrigger aria-label="Store visibility"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="public">Public</SelectItem><SelectItem value="private">Private draft</SelectItem></SelectContent></Select></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => { setEditing(null); setError(''); }}>Cancel</Button><Button type="submit">Apply to preview</Button></div>
      </form> : <>
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => { setNotice(''); setEditing({ id: crypto.randomUUID(), title: '', description: '', price: '', quantity: '1', visibility: 'private', deleted: false }); }}><Plus />New preview draft</Button><Button size="sm" variant="outline" onClick={() => { setDrafts(products.map(fromProduct)); setNotice('Preview reset. The store is unchanged.'); }}><Undo2 />Reset preview</Button></div>
        {!drafts.length && <p className="py-6 text-sm text-muted-foreground">No PB Store products yet.</p>}
        <div className="divide-y divide-border">{drafts.map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{row.title}</h3><p className="text-sm text-muted-foreground">${Number(row.price).toFixed(2)} · {row.quantity} in stock · {row.deleted ? 'Removed from preview' : row.visibility === 'private' ? 'Private draft' : 'Public'}</p></div>
          <div className="flex shrink-0 gap-2">{row.deleted ? <Button size="sm" variant="outline" onClick={() => setDrafts(rows => rows.map(item => item.id === row.id ? { ...item, deleted: false } : item))}><Undo2 />Undo</Button> : <><Button size="icon" variant="outline" aria-label={`Edit ${row.title}`} title="Edit product" onClick={() => { setEditing(row); setNotice(''); }}><Pencil /></Button><Button size="icon" variant="outline" aria-label={`Delete ${row.title}`} title="Delete product" onClick={() => setDeleting(row.id)}><Trash2 /></Button></>}</div>
        </article>)}</div>
        {deleting && <div className="border-t border-border pt-4"><p className="mb-3 text-sm">Remove this product from the preview? The real product and its orders will not change.</p><div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" onClick={() => { setDrafts(rows => rows.map(row => row.id === deleting ? { ...row, deleted: true } : row)); setDeleting(null); setNotice('Removed from preview only. No deletion history was saved.'); }}>Remove from preview</Button></div></div>}
      </>}
    </DialogContent>
  </Dialog>;
}