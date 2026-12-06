import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { getSellerTaxFormStatus, submitSellerTaxForm } from "@/lib/taxForms.functions";

export const Route = createFileRoute("/seller/tax-form")({
  head: () => ({ meta: [
    { title: "Seller tax form — PullBid Live" },
    { name: "description", content: "Tax details sellers certify for year-end reporting." },
    { name: "robots", content: "noindex" },
  ] }),
  component: TaxFormPage,
});

const CLASSES: [string, string][] = [
  ["individual", "Individual"], ["sole_proprietor", "Sole proprietor"], ["single_member_llc", "Single-member LLC"],
  ["c_corporation", "C corporation"], ["s_corporation", "S corporation"], ["partnership", "Partnership"],
  ["trust_estate", "Trust or estate"], ["llc_c", "LLC taxed as C corporation"], ["llc_s", "LLC taxed as S corporation"],
  ["llc_p", "LLC taxed as partnership"], ["other", "Other"],
];
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

function TaxFormPage() {
  const { user, loading } = useAuth();
  const status = useServerFn(getSellerTaxFormStatus), submit = useServerFn(submitSellerTaxForm);
  const q = useQuery({ queryKey: ["seller-tax-form", user?.id], enabled: !!user, retry: false, queryFn: () => status() });
  const [f, setF] = useState({ legalName: "", businessName: "", taxClassification: "individual", tinType: "ssn", tin: "", addressState: "", addressPostalCode: "", certified: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<{ notice: string; last4: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => { setF((p) => ({ ...p, [k]: v })); setResult(null); };

  async function check(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErrors([]); setResult(null);
    try {
      const r = await submit({ data: f });
      if (!r.ok) setErrors(r.errors);
      else { setResult({ notice: r.notice, last4: r.wouldKeep.tinLast4 }); setF((p) => ({ ...p, tin: "" })); }
    } catch { setErrors(["The form could not be checked. Please try again."]); }
    finally { setBusy(false); }
  }

  if (loading) return <AppShell><p className="p-6 text-sm text-muted-foreground">Loading…</p></AppShell>;
  if (!user) return <AppShell><div className="p-8 text-center"><h1 className="text-lg font-bold">Sign in required</h1><Link to="/auth" search={{ returnTo: "/seller/tax-form" }} className="mt-4 inline-block text-sm text-primary">Sign in</Link></div></AppShell>;
  return (
    <AppShell>
      <form onSubmit={check} className="mx-auto max-w-xl space-y-5 px-4 py-6">
        <div className="pb-hero p-4 sm:p-5">
          <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Seller tax form</h1>
          <p className="mt-1 text-sm text-muted-foreground">Used only for year-end tax reporting. We keep the last 4 digits of your tax ID number; the full number goes to our payment provider and is never stored by PullBid Live.</p>
        </div>
        {q.data && !q.data.open && <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">{q.data.notice}</p>}
        {q.data?.onFile && <p className="rounded-md border border-border p-3 text-sm">On file: {q.data.onFile.tinType.toUpperCase()} ending {q.data.onFile.last4} — {q.data.onFile.status}</p>}
        <div className="space-y-2"><Label htmlFor="legalName">Legal name (as on your tax return)</Label><Input id="legalName" value={f.legalName} onChange={(e) => set("legalName", e.target.value)} autoComplete="name" maxLength={200} /></div>
        <div className="space-y-2"><Label htmlFor="businessName">Business name (optional)</Label><Input id="businessName" value={f.businessName} onChange={(e) => set("businessName", e.target.value)} maxLength={200} /></div>
        <div className="space-y-2"><Label htmlFor="taxClassification">Tax classification</Label>
          <select id="taxClassification" className={select} value={f.taxClassification} onChange={(e) => set("taxClassification", e.target.value)}>{CLASSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
          <div className="space-y-2"><Label htmlFor="tinType">Tax ID type</Label>
            <select id="tinType" className={select} value={f.tinType} onChange={(e) => set("tinType", e.target.value)}><option value="ssn">SSN</option><option value="ein">EIN</option><option value="itin">ITIN</option></select></div>
          <div className="space-y-2"><Label htmlFor="tin">Tax ID number</Label><Input id="tin" value={f.tin} onChange={(e) => set("tin", e.target.value)} inputMode="numeric" autoComplete="off" maxLength={11} type="password" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label htmlFor="addressState">State</Label><Input id="addressState" value={f.addressState} onChange={(e) => set("addressState", e.target.value.toUpperCase())} maxLength={2} autoComplete="address-level1" /></div>
          <div className="space-y-2"><Label htmlFor="addressPostalCode">ZIP code</Label><Input id="addressPostalCode" value={f.addressPostalCode} onChange={(e) => set("addressPostalCode", e.target.value)} maxLength={10} autoComplete="postal-code" /></div>
        </div>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={f.certified} onChange={(e) => set("certified", e.target.checked)} />
          <span>Under penalties of perjury, I certify that the name and tax ID number above are correct and that I am a U.S. person.</span></label>
        {errors.length > 0 && <ul role="alert" className="space-y-1 rounded-md border border-destructive p-3 text-sm text-destructive">{errors.map((x) => <li key={x}>{x}</li>)}</ul>}
        {result && <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">Your details passed the checks (tax ID ending {result.last4}). {result.notice}</p>}
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Checking…" : q.data?.open ? "Submit tax form" : "Check my details"}</Button>
      </form>
    </AppShell>
  );
}
