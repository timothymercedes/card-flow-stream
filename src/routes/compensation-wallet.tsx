import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gift, Lock, RotateCcw, ShoppingBag, Wallet } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, MetricCard, PageTitle, Panel } from "@/components/PageKit";
import { Switch } from "@/components/ui/switch";
import { ProgrammeNotice, SimpleTable, useRun, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getCompensationWalletFn, setWalletAutoApplyFn } from "@/lib/pickupCenter.functions";
import { WALLET_LABELS, money } from "@/lib/pickupCenter";

export const Route = createFileRoute("/compensation-wallet")({
  component: CompensationWallet,
  head: () => ({ meta: [
    { title: "Compensation Wallet — PullBid Live" }, { name: "description", content: "Credit you received when someone missed a protected Local Pickup, and where you spent it." },
    { property: "og:title", content: "Compensation Wallet — PullBid Live" }, { property: "og:description", content: "Your PullBid Live compensation credit and its history." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

function CompensationWallet() {
  const { user, loading } = useAuth();
  const read = useServerFn(getCompensationWalletFn), save = useServerFn(setWalletAutoApplyFn);
  const { data: w, failed, reload } = useServerLoad(() => read(), !!user);
  const { busy, run } = useRun(reload);
  const known = !!w?.state.installed;
  const v = (cents: number | undefined) => (known ? money(cents) : null);
  return (
    <AppShell>
      <section className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        <Link to="/pickup" className="text-sm text-primary">Local Pickup</Link>
        <PageTitle icon={Wallet} tone="gold" title="Compensation Wallet" subtitle="Credit you receive when the other person misses a protected pickup. Spend it on PullBid Live; it can't be withdrawn as cash." />
        {!user ? <EmptyPanel icon={Wallet} title={loading ? "Loading…" : "Sign in to see your wallet"} actions={loading ? undefined : <Link to="/auth" search={{ returnTo: "/compensation-wallet" }} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Sign In</Link>} />
          : !w ? <EmptyPanel compact role="status" tone={failed ? "error" : "primary"} title={failed ? "Couldn't load your wallet" : "Loading your wallet…"} /> : (
          <>
            <ProgrammeNotice state={w.state} />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <MetricCard icon={Wallet} tone="gold" label="Available" value={v(w.availableCents)} />
              <MetricCard icon={Lock} label="Held for purchases" value={v(w.reservedCents)} hint="Bids and checkouts in progress" />
              <MetricCard icon={Gift} label="Received in total" value={v(w.creditedCents)} />
              <MetricCard icon={ShoppingBag} label="Spent" value={v(w.redeemedCents)} />
              <MetricCard icon={RotateCcw} label="Restored after refunds" value={v(w.restoredCents)} />
            </div>
            {known && (
              <Panel title="Use my credit automatically">
                <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <span className="min-w-0 text-muted-foreground">Apply available credit first at checkout and on winning bids. You can still change this for each purchase.</span>
                  <Switch checked={w.autoApply} disabled={busy} onCheckedChange={(on) => run(() => save({ data: { on } }), on ? "Credit will be applied automatically." : "Credit will only be used when you choose it.")} aria-label="Use my credit automatically" />
                </label>
              </Panel>
            )}
            <Panel title="History">
              <SimpleTable rows={w.entries} rowKey={(e) => e.id} empty={known ? "No compensation yet. Credit appears here only after a confirmed no-show penalty has actually been collected." : "No history."} columns={[
                { head: "Date", cell: (e) => when(e.createdAt) }, { head: "What happened", cell: (e) => WALLET_LABELS[e.kind] },
                { head: "Available", right: true, cell: (e) => e.availableCents ? money(e.availableCents) : "—" }, { head: "Held", right: true, cell: (e) => e.reservedCents ? money(e.reservedCents) : "—" },
              ]} />
            </Panel>
          </>
        )}
      </section>
    </AppShell>
  );
}
