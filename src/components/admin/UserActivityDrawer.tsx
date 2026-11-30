import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { getUserActivityFn } from "@/lib/trustSafety.functions";
import { RiskBadge } from "./RiskBadge";

type Activity = Awaited<ReturnType<typeof getUserActivityFn>>;

export function UserActivityDrawer({ userId, onOpenChange }: { userId: string | null; onOpenChange: (open: boolean) => void }) {
  const load = useServerFn(getUserActivityFn);
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("All");

  useEffect(() => {
    if (!userId) return;
    setData(null); setError(null); setFilter("All");
    load({ data: { userId } }).then(setData, (e) => setError(e instanceof Error ? e.message : "Couldn't load activity"));
  }, [userId, load]);

  const kinds = data ? ["All", ...Array.from(new Set(data.events.map((e) => e.kind)))] : [];
  const events = data ? data.events.filter((e) => filter === "All" || e.kind === filter) : [];
  const p = data?.profile as any;

  return (
    <Sheet open={!!userId} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            {p ? <Link to="/@{$username}" params={{ username: p.username }} className="hover:text-primary">@{p.username}</Link> : "User activity"}
          </SheetTitle>
          <SheetDescription>
            {p ? `${p.is_seller ? "Seller" : "Buyer"} · joined ${new Date(p.created_at).toLocaleDateString()}${p.verification_status === "verified" ? " · Verified" : ""}` : "Loading…"}
          </SheetDescription>
        </SheetHeader>
        {error && <p className="mt-4 rounded-lg bg-destructive/15 p-2 text-xs text-destructive">{error}</p>}
        {!data && !error && <p className="py-8 text-center text-xs text-muted-foreground">Loading activity…</p>}
        {data && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-4 gap-2 text-center">
              {([["Bought", data.counts.bought], ["Sold", data.counts.sold], ["Reported", data.counts.reports], ["Disputes", data.counts.disputes]] as const).map(([l, n]) => (
                <div key={l} className="rounded-lg bg-card p-2 ring-1 ring-border"><p className="text-base font-black">{n}</p><p className="text-[10px] text-muted-foreground">{l}</p></div>
              ))}
            </div>
            {data.risk && (
              <div className="flex items-center justify-between rounded-lg bg-card p-2.5 ring-1 ring-border">
                <span className="text-xs font-bold">Risk score</span>
                <RiskBadge score={data.risk.score} tier={data.risk.tier} />
              </div>
            )}
            <div className="flex flex-wrap gap-1">
              {kinds.map((k) => (
                <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${filter === k ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{k}</button>
              ))}
            </div>
            {events.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No recorded activity yet.</p>}
            {events.map((e, i) => (
              <div key={i} className="rounded-xl bg-card p-3 ring-1 ring-border">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{e.kind} · {new Date(e.at).toLocaleString()}</p>
                <p className="mt-0.5 break-words text-xs font-bold">{e.title}</p>
                {e.detail && <p className="mt-1 break-words text-[11px] text-muted-foreground">{e.detail}</p>}
              </div>
            ))}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
