import { StorageImage } from '@/components/StorageMedia';
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Upload, Vault } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ListingImageUpload } from "@/components/ListingImageUpload";

const CONDITIONS = [
  { value: "NM", label: "Near Mint" },
  { value: "LP", label: "Lightly Played" },
  { value: "MP", label: "Moderately Played" },
  { value: "Damaged", label: "Damaged" },
] as const;

type VaultRow = { id: string; name: string; image_url: string | null; accept_trades: boolean | null; visibility: string | null };

/**
 * Create a trade post: either open existing Vault cards for trade, or upload a new card
 * (real photos) straight into the Vault as open to trade. Posts appear in PB Trade / "Open for trade".
 */
export function CreateTradeDialog({ userId, open, onOpenChange }: { userId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [name, setName] = useState("");
  const [setName_, setSetName] = useState("");
  const [number, setNumber] = useState("");
  const [condition, setCondition] = useState<string>("NM");
  const [value, setValue] = useState("");
  const [wanted, setWanted] = useState("");
  const [plusCash, setPlusCash] = useState(false);

  const vaultQ = useQuery({
    queryKey: ["create-trade-vault", userId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.from("vault_cards")
        .select("id,name,image_url,accept_trades,visibility")
        .eq("user_id", userId).neq("status", "sold").eq("is_demo", false)
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as VaultRow[];
    },
  });

  const reset = () => { setSelected([]); setFront(""); setBack(""); setName(""); setSetName(""); setNumber(""); setCondition("NM"); setValue(""); setWanted(""); setPlusCash(false); };
  const done = (msg: string) => {
    toast.success(msg);
    qc.invalidateQueries({ queryKey: ["create-trade-vault", userId] });
    qc.invalidateQueries({ queryKey: ["trade-builder", userId] });
    qc.invalidateQueries({ queryKey: ["open-trade-cards"] });
    reset(); onOpenChange(false);
  };

  async function openVaultCards() {
    if (!selected.length) return toast.error("Pick at least one card from your Vault");
    setBusy(true);
    const { error } = await supabase.from("vault_cards")
      .update({ accept_trades: true, collection_only: false, visibility: "public", ...(plusCash ? { trade_plus_cash: true } : {}) } as never)
      .in("id", selected).eq("user_id", userId);
    setBusy(false);
    if (error) return toast.error(error.message);
    done(selected.length === 1 ? "Your card is now open for trade" : `${selected.length} cards are now open for trade`);
  }

  async function uploadCard() {
    if (!front || !back) return toast.error("Add a photo of the front and the back of your card");
    if (!name.trim()) return toast.error("Enter the card name");
    const v = Number(value);
    setBusy(true);
    const details = [wanted.trim() && `Looking for: ${wanted.trim()}`].filter(Boolean).join("\n");
    const { error } = await supabase.from("vault_cards").insert({
      user_id: userId, name: name.trim(), tcg_set: setName_.trim() || null, tcg_number: number.trim() || null,
      condition, description: details || null,
      image_url: front, back_image_url: back, original_image_url: front, image_source: "user_upload",
      image_gallery: [{ url: front, type: "user_upload", primary: true }, { url: back, type: "user_upload" }],
      estimated_value: v > 0 ? v : 0, ...(v > 0 ? { custom_price: v, custom_price_source: "owner" } : {}),
      accept_trades: true, trade_plus_cash: plusCash, collection_only: false, visibility: "public",
    } as never);
    setBusy(false);
    if (error) return toast.error(error.message);
    done("Trade posted — it's now in your Vault and open for trade");
  }

  const cards = vaultQ.data ?? [];
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create a trade</DialogTitle>
          <DialogDescription>Post cards you want to trade. Other collectors can find them in PB Trade and send you offers.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="upload">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="upload"><Upload className="mr-1 h-3.5 w-3.5" />Upload a card</TabsTrigger>
            <TabsTrigger value="vault"><Vault className="mr-1 h-3.5 w-3.5" />From my Vault</TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="space-y-3 pt-2">
            <div className="grid grid-cols-2 gap-2">
              <ListingImageUpload value={front} onChange={setFront} label="Front photo" />
              <ListingImageUpload value={back} onChange={setBack} label="Back photo" />
            </div>
            <p className="text-[11px] text-muted-foreground">Use real photos of your own card. AI images can't be used for trades.</p>
            <div className="space-y-1"><Label htmlFor="trade-name">Card name</Label><Input id="trade-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Charizard ex 199/165" maxLength={120} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label htmlFor="trade-set">Set (optional)</Label><Input id="trade-set" value={setName_} onChange={(e) => setSetName(e.target.value)} maxLength={80} /></div>
              <div className="space-y-1"><Label htmlFor="trade-number">Card number (optional)</Label><Input id="trade-number" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={20} /></div>
              <div className="space-y-1"><Label htmlFor="trade-condition">Condition</Label>
                <select id="trade-condition" value={condition} onChange={(e) => setCondition(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                  {CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label htmlFor="trade-value">Estimated value $ (optional)</Label><Input id="trade-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></div>
            </div>
            <div className="space-y-1"><Label htmlFor="trade-wanted">What do you want in return? (optional)</Label><Textarea id="trade-wanted" rows={2} value={wanted} onChange={(e) => setWanted(e.target.value)} maxLength={500} placeholder="Cards you're looking for" /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={plusCash} onChange={(e) => setPlusCash(e.target.checked)} />Open to trade plus cash</label>
            <Button className="w-full" disabled={busy} onClick={uploadCard}>{busy ? "Posting…" : "Post trade"}</Button>
          </TabsContent>

          <TabsContent value="vault" className="space-y-3 pt-2">
            {vaultQ.isPending && <p className="text-sm text-muted-foreground" role="status">Loading your Vault…</p>}
            {vaultQ.isError && <p role="alert" className="text-sm text-destructive">Your Vault couldn't load.</p>}
            {!vaultQ.isPending && !cards.length && <p className="text-sm text-muted-foreground">Your Vault is empty. Upload a card instead.</p>}
            <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto">
              {cards.map((c) => {
                const on = selected.includes(c.id);
                const already = c.accept_trades === true && c.visibility === "public";
                return (
                  <button key={c.id} type="button" disabled={already} aria-pressed={on} onClick={() => setSelected((s) => on ? s.filter((x) => x !== c.id) : [...s, c.id])}
                    className={`relative overflow-hidden rounded-lg text-left ring-1 ${on ? "ring-2 ring-primary" : "ring-border"} ${already ? "opacity-60" : ""}`}>
                    <div className="aspect-[3/4] bg-muted">{c.image_url && <StorageImage src={c.image_url} alt="" className="h-full w-full object-contain" loading="lazy" />}</div>
                    <p className="line-clamp-1 p-1 text-[11px] font-semibold">{c.name}</p>
                    {already && <span className="absolute left-1 top-1 rounded bg-primary px-1 text-[9px] font-bold text-primary-foreground">OPEN</span>}
                    {on && <Check className="absolute right-1 top-1 h-4 w-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={plusCash} onChange={(e) => setPlusCash(e.target.checked)} />Open to trade plus cash</label>
            <Button className="w-full" disabled={busy || !selected.length} onClick={openVaultCards}>{busy ? "Saving…" : `Open ${selected.length || ""} for trade`}</Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
