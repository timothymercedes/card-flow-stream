import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, FlaskConical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { PageTitle } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { listLiveTestAccounts, setLiveTestAccount } from "@/lib/liveTestAccounts.functions";
import { TesterAccountsCard } from "@/components/admin/TesterAccountsCard";

export const Route = createFileRoute("/admin/test-accounts")({
  head: () => ({ meta: [
    { title: "Test accounts — Admin" },
    { name: "description", content: "Designated accounts for controlled real-money test payments." },
    { name: "robots", content: "noindex" },
  ] }),
  component: Page,
});

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function Page() {
  const qc = useQueryClient();
  const load = useServerFn(listLiveTestAccounts), change = useServerFn(setLiveTestAccount);
  const q = useQuery({ queryKey: ["live-test-accounts"], retry: false, queryFn: () => load() });
  const [name, setName] = useState("");
  const m = useMutation({
    mutationFn: (v: { account: string; on: boolean }) => change({ data: v }),
    onSuccess: (r, v) => {
      if (!r.ok) return void toast.error(r.reason === "limit" ? "The list is full (ten accounts). Remove one first." : r.reason === "not_found" ? "No account has that username." : r.reason === "not_staff" ? "Only Owner and Admin accounts can be authorized for production testing." : "Only the Owner, after the personal staff code, can change this list.");
      toast.success(!r.changed ? "Nothing to change." : v.on ? "Account added to the test list." : "Account removed from the test list.");
      if (v.on) setName("");
      void qc.invalidateQueries({ queryKey: ["live-test-accounts"] });
      void qc.invalidateQueries({ queryKey: ["owner-live-test-readiness"] });
    },
    onError: () => toast.error("That change could not be saved. Please try again."),
  });
  const d = q.data;
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Link to="/admin" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Portal</Link>
        <div className="pb-hero p-4 sm:p-5"><PageTitle icon={FlaskConical} tone="highlight" title="Test accounts" subtitle="Accounts allowed to take part in controlled real-money test payments. Being listed charges nobody." /></div>
        <TesterAccountsCard />
        {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {d && !d.ok && <p role="alert" className="text-sm text-destructive">This screen is for the Owner and Admins, or the list could not be read.</p>}
        {d?.ok && <>
          <Card className="p-4" data-testid="test-accounts-status">
            <h2 className="font-semibold">Status</h2>
            <ul className="mt-2 space-y-1 text-sm">
              <li>Real test payments: <strong>{d.publicSalesOpen ? "not needed — real sales are open to everyone" : d.approved ? "switched on by the Owner in the Production Testing Center" : "off — the Owner has not switched production testing on, so no real charge is possible"}</strong></li>
              <li>Largest single test checkout, with shipping and tax: <strong>{money(d.capCents)}</strong> (testing only; not a platform rule). Only the Owner changes the list and the limits.</li>
              <li>A test payment needs a listed buyer and a different listed seller. Everyone else stays blocked.</li>
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold">Designated accounts ({d.accounts.length} of 10)</h2>
            <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) m.mutate({ account: name.trim(), on: true }); }}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="@username" aria-label="Username to add" maxLength={80} />
              <Button type="submit" disabled={m.isPending || !name.trim()}>Add account</Button>
            </form>
            {d.accounts.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No accounts are listed.</p> : (
              <ul className="mt-3 divide-y divide-border" data-testid="test-accounts-list">
                <PagedRecords rows={d.accounts} as="li" label="accounts">{(page) => page.map((a) => (
                  <li key={a.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                    <div className="min-w-0"><p className="truncate font-bold">@{a.username ?? "unknown"}{a.staff_role && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold capitalize">{a.staff_role}</span>}</p>
                      <p className="truncate text-xs text-muted-foreground">Added {new Date(a.added_at).toLocaleString()}{a.added_by ? ` by @${a.added_by}` : ""}</p></div>
                    <Button variant="outline" size="sm" disabled={m.isPending} aria-label={`Remove @${a.username ?? a.user_id}`} onClick={() => { if (confirm(`Remove @${a.username ?? "this account"} from the test list?`)) m.mutate({ account: a.user_id, on: false }); }}><Trash2 className="h-4 w-4" /> Remove</Button>
                  </li>
                ))}</PagedRecords>
              </ul>
            )}
          </Card>
          <Card className="p-4">
            <h2 className="font-semibold">History</h2>
            {d.history.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No changes yet. The starting accounts were set when this list was created.</p> : (
              <ul className="mt-2 space-y-1 text-sm" data-testid="test-accounts-history">
                <PagedRecords rows={d.history} as="li" label="changes">{(page) => page.map((h) => <li key={h.id}><span className="text-muted-foreground">{new Date(h.at).toLocaleString()}</span> — @{h.actor ?? "unknown"} ({h.actor_role}) {h.action} @{h.username ?? "unknown"}</li>)}</PagedRecords>
              </ul>
            )}
          </Card>
        </>}
      </div>
    </AppShell>
  );
}
