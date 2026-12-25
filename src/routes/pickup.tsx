import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, MapPin, Wallet } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel, PageTitle, Panel } from "@/components/PageKit";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PickupCard } from "@/components/pickup/PickupCard";
import { ExploreNearby } from "@/components/pickup/ExploreNearby";
import { PickupSelling } from "@/components/pickup/PickupSelling";
import { PickupIdCheck } from "@/components/pickup/PickupIdCheck";
import { ProgrammeNotice, useServerLoad, when } from "@/components/pickup/PickupKit";
import { useAuth } from "@/hooks/useAuth";
import { getPickupsFn } from "@/lib/pickupCenter.functions";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const TABS = ["explore", "mine", "sales", "calendar"] as const;
export const Route = createFileRoute("/pickup")({
  validateSearch: (s: Record<string, unknown>): { tab?: string } => (typeof s["tab"] === "string" ? { tab: s["tab"] } : {}),
  component: PickupCenter,
  head: () => ({ meta: [
    { title: "Local Pickup — PullBid Live" }, { name: "description", content: "Shop locally. Meet safely. Pick up with confidence." },
    { property: "og:title", content: "Local Pickup — PullBid Live" }, { property: "og:description", content: "Shop locally. Meet safely. Pick up with confidence." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});

function PickupCenter() {
  useTxLanguage();
  const { user, loading } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const read = useServerFn(getPickupsFn);
  const { data, failed, reload } = useServerLoad(() => read(), !!user);
  const tab = (TABS as readonly string[]).includes(search.tab ?? "") ? search.tab! : "mine";
  const buying = data?.pickups.filter((p) => p.role === "buyer") ?? [];
  const selling = data?.pickups.filter((p) => p.role === "seller") ?? [];
  const dated = (data?.pickups ?? []).filter((p) => p.appointment && !p.pickedUpAt && !p.cancelledAt).sort((a, b) => a.appointment!.startsAt.localeCompare(b.appointment!.startsAt));
  const list = (rows: typeof buying, empty: string) => !data ? <EmptyPanel compact role="status" title={failed ? tx("Couldn't load your pickups") : tx("Loading your pickups…")} tone={failed ? "error" : "primary"} />
    : rows.length ? <div className="grid gap-3 lg:grid-cols-2">{rows.map((p) => <PickupCard key={p.orderId} p={p} onChanged={reload} />)}</div>
    : <EmptyPanel compact icon={MapPin} title={tx(empty)} />;
  return (
    <AppShell>
      <section className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <PageTitle icon={MapPin} tone="gold" title={tx("Local Pickup")} subtitle={tx("Shop locally. Meet safely. Pick up with confidence.")} />
          <Link to="/compensation-wallet" className="pb-chip shrink-0 text-xs font-bold"><Wallet className="mr-1 inline h-3.5 w-3.5" />{tx("Compensation Wallet")}</Link>
        </div>
        {!user ? (
          <EmptyPanel icon={MapPin} title={loading ? tx("Loading…") : tx("Sign in to see your pickups")} actions={loading ? undefined : <Link to="/auth" search={{ returnTo: "/pickup" }} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">{tx("Sign In")}</Link>}>{tx("Your appointments, meeting details and handover codes are private to your account.")}</EmptyPanel>
        ) : (
          <>
            {data && <ProgrammeNotice state={data.state} />}
            <PickupIdCheck onVerified={reload} />
            <Tabs value={tab} onValueChange={(v) => navigate({ to: ".", search: { tab: v }, replace: true })}>
              <TabsList className="flex h-auto flex-wrap justify-start">
                <TabsTrigger value="explore">{tx("Explore Nearby")}</TabsTrigger>
                <TabsTrigger value="mine">{tx("My Pickups")}{buying.length ? ` (${buying.length})` : ""}</TabsTrigger>
                <TabsTrigger value="sales">{tx("Pickup Sales")}{selling.length ? ` (${selling.length})` : ""}</TabsTrigger>
                <TabsTrigger value="calendar">{tx("Pickup Calendar")}</TabsTrigger>
              </TabsList>
              <TabsContent value="explore"><ExploreNearby /></TabsContent>
              <TabsContent value="mine">{list(buying, "You have no pickups to collect")}</TabsContent>
              <TabsContent value="sales"><div className="space-y-4">{list(selling, "You have no pickup sales")}<PickupSelling userId={user.id} /></div></TabsContent>
              <TabsContent value="calendar">
                <Panel title={tx("Upcoming appointments")}>
                  {dated.length ? <ul className="space-y-2">{dated.map((p) => (
                    <li key={p.orderId} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-sm"><CalendarDays className="h-4 w-4 text-gold" />
                      <span className="min-w-0"><span className="font-semibold">{when(p.appointment!.startsAt)}</span> · <span className="text-muted-foreground">{tx(p.role === "buyer" ? "Collect" : "Hand over")} "{p.title}"</span></span></li>
                  ))}</ul> : <p className="py-3 text-center text-xs text-muted-foreground">{tx("No confirmed appointments.")}</p>}
                </Panel>
              </TabsContent>
            </Tabs>
          </>
        )}
      </section>
    </AppShell>
  );
}
