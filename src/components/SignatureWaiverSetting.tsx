import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { setSignatureWaiverPolicy } from "@/lib/shippo.functions";

/** Seller setting: may buyers skip signature confirmation on $100+ packages? */
export function SignatureWaiverSetting({ userId }: { userId: string }) {
  const save = useServerFn(setSignatureWaiverPolicy);
  const [allow, setAllow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.from("profiles").select("allow_signature_waiver").eq("id", userId).maybeSingle()
      .then(({ data }) => setAllow(!!(data as any)?.allow_signature_waiver));
  }, [userId]);
  return <div className="rounded-xl border border-primary/30 bg-card p-3 space-y-1">
    <p className="text-sm font-bold">Packages worth $100+</p>
    <p className="text-[11px] text-muted-foreground">These are always insured (buyer pays) and need a signature on delivery.</p>
    <label className="flex items-center justify-between text-xs">
      <span>Let buyers skip the signature</span>
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={allow} disabled={busy}
        onChange={async (e) => {
          const next = e.target.checked; setBusy(true);
          try { await save({ data: { allow: next } }); setAllow(next); toast.success("Saved"); }
          catch (err: any) { toast.error(err.message || "Couldn't save"); }
          finally { setBusy(false); }
        }} />
    </label>
  </div>;
}
