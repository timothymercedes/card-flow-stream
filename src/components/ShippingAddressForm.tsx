import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { ShippingAddress, validateAddress, submitCheckedAddress } from "@/lib/address";
import { AlertTriangle, CheckCircle2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { checkDeliveryAddress, saveVerifiedShippingAddress } from "@/lib/addressCheck.functions";
import { carrierCheckApplies, addressCheckProblem, type CarrierCheck } from "@/lib/addressCheck";
import { tx, useTxLanguage } from "@/lib/phase2Text";

/**
 * ShippingAddressForm — reusable inline form to view, validate, and save the
 * signed-in user's default shipping address. Reads/writes the same `profiles`
 * columns the rest of the platform already uses (orders snapshot, payouts,
 * winner shipping RPC). Calls `saveShippingAddress` which also writes an
 * audit log entry on every change.
 *
 * Mount it inline in checkout (block until valid) or in settings (manage).
 */
export function ShippingAddressForm({
  onSaved,
  compact,
  profileSave = true,
  busy = false,
  saveLabel,
}: {
  onSaved?: (addr: ShippingAddress) => void;
  compact?: boolean;
  /** false: the address is carrier-checked and handed to onSaved only. The member's saved profile address is never written. */
  profileSave?: boolean;
  /** The caller is still working on the address it was handed. */
  busy?: boolean;
  saveLabel?: string;
}) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [a, setA] = useState<ShippingAddress>({
    full_name: "", address_line1: "", address_city: "",
    address_state: "", address_zip: "", address_country: "US", phone: "",
  });

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    supabase.from("profiles")
      .select("full_name,address_line1,address_city,address_state,address_zip,address_country,phone")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          const next = {
            full_name: data.full_name ?? "",
            address_line1: data.address_line1 ?? "",
            address_city: data.address_city ?? "",
            address_state: data.address_state ?? "",
            address_zip: data.address_zip ?? "",
            address_country: (data.address_country ?? "US").toUpperCase(),
            phone: (data as any).phone ?? "",
          };
          setA(next);
        }
        setLoading(false);
      });
    // Keyed on the member, not the session object: a session refresh must not wipe what is being typed.
  }, [user?.id]);

  useTxLanguage();
  const askCarrier = useServerFn(checkDeliveryAddress);
  const saveAddressFn = useServerFn(saveVerifiedShippingAddress);
  const queryClient = useQueryClient();
  const addressMutation = useMutation({ mutationFn: saveAddressFn, onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["profiles"] }); } });
  // A second tap never overrides an unconfirmed carrier answer.
  const [carrier, setCarrier] = useState<{ key: string; result: CarrierCheck } | null>(null);
  const [checking, setChecking] = useState(false);
  const addressKey = [a.address_line1, a.address_city, a.address_state, a.address_zip, a.address_country].map((x) => (x ?? "").trim().toUpperCase()).join("|");
  const carrierNote = carrier && carrier.key === addressKey ? carrier.result : null;

  const v = validateAddress(a);

  async function save() {
    if (!user) return;
    if (!v.ok) {
      toast.error(`Missing: ${v.missing.join(", ")}`);
      return;
    }
    if (carrierCheckApplies(a.address_country) && carrier?.key !== addressKey) {
      setChecking(true);
      let result: CarrierCheck | null = null;
      try {
        result = await askCarrier({ data: {
          name: (a.full_name ?? "").trim().slice(0, 120), street: (a.address_line1 ?? "").trim(), city: (a.address_city ?? "").trim(),
          state: (a.address_state ?? "").trim(), zip: (a.address_zip ?? "").trim(), country: "US",
        } });
      } catch { result = null; } finally { setChecking(false); }
      result = result ?? { status: "unavailable", reasons: [], suggestion: null };
      setCarrier({ key: addressKey, result });
      const problem = addressCheckProblem(a.address_country, result);
      if (problem) { toast.error(tx(problem)); return; }
      if (result.suggestion) return;
    }
    setSaving(true);
    try {
      // An order-specific correction (profileSave false) hands the checked address to the caller; the saved profile address stays as it is.
      const done = await submitCheckedAddress(a, { profileSave, saveProfile: (x) => addressMutation.mutateAsync({ data: { name: x.full_name ?? "", street: x.address_line1 ?? "", city: x.address_city ?? "", state: x.address_state ?? "", zip: x.address_zip ?? "", country: x.address_country ?? "US", phone: x.phone ?? "" } }) });
      if (done.profileSaved) { setA(done.address); toast.success("Shipping address saved"); }
      onSaved?.(done.address);
    } catch (e: any) {
      toast.error(e.message || "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="rounded-xl bg-muted/40 p-4 text-xs text-muted-foreground">Loading address…</div>;

  return (
    <div className={`space-y-2.5 ${compact ? "" : "rounded-xl border border-border bg-card p-4"}`}>
      {!compact && (
        <div className="flex items-center gap-2 pb-1">
          <MapPin className="h-4 w-4 text-primary" />
          <p className="text-sm font-bold">Shipping address</p>
          {carrierNote?.status === "verified" && <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-500" aria-label="Carrier verified" />}
        </div>
      )}

      <Field label="Full name" v={a.full_name ?? ""} on={(x) => setA({ ...a, full_name: x })} />
      <Field label="Street address" v={a.address_line1 ?? ""} on={(x) => setA({ ...a, address_line1: x })} placeholder="123 Main St, Apt 4" />
      <div className="grid grid-cols-2 gap-2">
        <Field label="City" v={a.address_city ?? ""} on={(x) => setA({ ...a, address_city: x })} />
        <Field label="State / Province" v={a.address_state ?? ""} on={(x) => setA({ ...a, address_state: x })} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="ZIP / Postal code" v={a.address_zip ?? ""} on={(x) => setA({ ...a, address_zip: x })} />
        <Field label="Country (2-letter)" v={a.address_country ?? ""} on={(x) => setA({ ...a, address_country: x.toUpperCase() })} maxLength={2} />
      </div>
      <Field label="Phone (optional)" v={a.phone ?? ""} on={(x) => setA({ ...a, phone: x })} placeholder="+1 555 123 4567" />

      {v.missing.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/30">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Missing: {v.missing.join(", ")}</span>
        </div>
      )}
      {v.warnings.map((w, i) => (
        <div key={i} className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/30">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{w}</span>
        </div>
      ))}

      {carrierNote?.status === "unconfirmed" && (
        <div data-testid="address-unconfirmed" role="alert" className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/30">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            {tx("The carrier could not verify this delivery address. Check the street, apartment, city and ZIP before continuing.")}
            {carrierNote.reasons.length > 0 && <span className="mt-1 block opacity-80">{carrierNote.reasons.join(" ")}</span>}
          </span>
        </div>
      )}
      {carrierNote?.suggestion && (
        <div data-testid="address-suggestion" className="space-y-2 rounded-lg bg-muted/50 px-3 py-2 text-xs ring-1 ring-border">
          <p className="font-bold">{tx("The carrier suggests this address:")}</p>
          <p className="break-words text-muted-foreground">
            {carrierNote.suggestion.street}, {carrierNote.suggestion.city}, {carrierNote.suggestion.state} {carrierNote.suggestion.zip}
          </p>
          <button
            type="button"
            onClick={() => {
              const s = carrierNote.suggestion!;
              setCarrier(null);
              setA({ ...a, address_line1: s.street, address_city: s.city, address_state: s.state, address_zip: s.zip });
            }}
            className="w-full rounded-lg bg-secondary py-2 text-xs font-bold text-secondary-foreground"
          >
            {tx("Use suggested address")}
          </button>
        </div>
      )}

      <button
        onClick={save}
        disabled={saving || busy || checking || !v.ok || (carrierCheckApplies(a.address_country) && carrierNote?.status === "unconfirmed")}
        className="w-full rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-40"
      >
        {checking ? tx("Checking address…") : saving || busy ? "Saving…" : saveLabel ?? "Save shipping address"}
      </button>
    </div>
  );
}

function Field({ label, v, on, placeholder, maxLength }: { label: string; v: string; on: (x: string) => void; placeholder?: string; maxLength?: number }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <input
        value={v}
        onChange={(e) => on(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-none ring-1 ring-transparent focus:ring-primary"
      />
    </label>
  );
}
