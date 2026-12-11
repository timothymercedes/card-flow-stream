import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMemberActivitySummaryFn } from "@/lib/ticketCases.functions";
import { ticketNumber } from "@/lib/ticketCases";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const words = (s: string | null) => (s ?? "—").replace(/_/g, " ");

/** The rest of a member's record in one place: live shows, trades, Vault, support tickets, security alerts and linked-account reviews. Unknown figures show a dash. */
export function MemberActivitySummary({ memberId }: { memberId: string }) {
  const load = useServerFn(getMemberActivitySummaryFn);
  const q = useQuery({ queryKey: ["member-activity", memberId], queryFn: () => load({ data: { memberId } }), staleTime: 30_000, retry: false });
  if (q.isPending) return <section className="mt-3 rounded-lg border bg-card p-3 text-xs text-muted-foreground" role="status">Loading activity…</section>;
  if (q.isError || !q.data) return <section className="mt-3 rounded-lg border bg-card p-3 text-xs" role="alert">Activity across the platform couldn’t load. <button className="underline" onClick={() => void q.refetch()}>Try again</button></section>;
  const { counts: c, recentShows, recentTickets, recentAlerts } = q.data;
  const figures: [string, number | null][] = [["Live shows", c.shows], ["Trades", c.trades], ["Vault items", c.vault], ["Support tickets", c.tickets], ["Open security alerts", c.alertsOpen], ["Linked-account reviews", c.links]];
  return (
    <section className="mt-3 rounded-lg border bg-card p-3" data-testid="member-activity">
      <h4 className="text-sm font-semibold">Activity across the platform</h4>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {figures.map(([label, n]) => <div key={label} className="rounded-lg bg-muted p-2"><dt className="text-[10px] text-muted-foreground">{label}</dt><dd className="text-base font-bold">{n === null ? "—" : n.toLocaleString()}</dd></div>)}
      </dl>
      <div className="mt-3 grid gap-3 text-xs md:grid-cols-3">
        <div><p className="font-semibold">Recent live shows</p>{recentShows.length ? recentShows.map((s) => <p key={s.id} className="truncate">{s.title ?? "Untitled show"} · {words(s.status)} · {day(s.created_at)}</p>) : <p className="text-muted-foreground">None.</p>}</div>
        <div><p className="font-semibold">Recent support tickets</p>{recentTickets.length ? recentTickets.map((t) => <p key={t.id} className="truncate">{ticketNumber(t.id)} · {t.subject} · {t.status}</p>) : <p className="text-muted-foreground">None.</p>}</div>
        <div><p className="font-semibold">Recent security alerts</p>{recentAlerts.length ? recentAlerts.map((a) => <p key={a.id} className="truncate">{words(a.event)} · {words(a.status)} · {day(a.created_at)}</p>) : <p className="text-muted-foreground">None.</p>}</div>
      </div>
    </section>
  );
}
