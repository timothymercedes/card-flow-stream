import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ListingPhotoManager } from "@/components/ListingPhotoManager";
import { createPbStoreProduct } from "@/lib/pbStore.functions";
import { pbStoreProductSchema, PB_STORE_CATEGORIES, PB_STORE_CONDITIONS } from "@/lib/pbStore";

const CATEGORY_LABELS: Record<(typeof PB_STORE_CATEGORIES)[number], string> = {
  pokemon: "Pokémon", sports: "Sports cards", one_piece: "One Piece", yugioh: "Yu-Gi-Oh!", mtg: "Magic: The Gathering",
  lorcana: "Lorcana", sealed: "Sealed product", supplies: "Card supplies", other_tcg: "Other TCG",
};
const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Staff-only form that publishes a fixed-price PB Store product (Buy Now / Add to Cart only). */
export function AddPbStoreProductDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const create = useServerFn(createPbStoreProduct);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof PB_STORE_CATEGORIES)[number]>("pokemon");
  const [condition, setCondition] = useState<(typeof PB_STORE_CONDITIONS)[number]>("NM");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [shipping, setShipping] = useState("0");
  const [photos, setPhotos] = useState<string[]>([]);

  const m = useMutation({
    mutationFn: (input: unknown) => create({ data: input as never }),
    onSuccess: () => {
      toast.success("Product is live in PB Store");
      qc.invalidateQueries({ queryKey: ["pb-store-products"] });
      setTitle(""); setDescription(""); setPrice(""); setQuantity("1"); setShipping("0"); setPhotos([]);
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "The product couldn't be saved."),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = pbStoreProductSchema.safeParse({ title, description, category, condition, price: Number(price), quantity: Number(quantity), shippingPrice: Number(shipping || 0), photos });
    if (!parsed.success) return toast.error(parsed.error.issues[0]?.message ?? "Check the form");
    m.mutate(parsed.data);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!m.isPending) onOpenChange(v); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a PB Store product</DialogTitle>
          <DialogDescription>Fixed price only — shoppers can Add to Cart or Buy Now. Use 2–10 real photos.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <ListingPhotoManager value={photos} onChange={setPhotos} label="Product photos" />
          <div><Label htmlFor="pbs-title">Product name</Label><Input id="pbs-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} /></div>
          <div><Label htmlFor="pbs-desc">Description</Label><Textarea id="pbs-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label htmlFor="pbs-cat">Category</Label>
              <select id="pbs-cat" className={selectCls} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                {PB_STORE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select></div>
            <div><Label htmlFor="pbs-cond">Condition</Label>
              <select id="pbs-cond" className={selectCls} value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
                {PB_STORE_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><Label htmlFor="pbs-price">Price ($)</Label><Input id="pbs-price" inputMode="decimal" type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            <div><Label htmlFor="pbs-qty">Quantity</Label><Input id="pbs-qty" type="number" min="1" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
            <div><Label htmlFor="pbs-ship">Shipping ($)</Label><Input id="pbs-ship" type="number" min="0" step="0.01" value={shipping} onChange={(e) => setShipping(e.target.value)} /></div>
          </div>
          <Button type="submit" className="w-full" disabled={m.isPending}>{m.isPending ? "Publishing…" : "Publish to PB Store"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
