import { PagedRecords } from '@/components/admin/ManagementKit';
import { feePct } from "@/lib/approvedFeeSchedule";
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_RATE } from "@/lib/introPromotion";
import { useEffect, useState } from "react";
import { promoBlockerMessage } from "@/lib/introPromotion";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getPromotionOverviewFn, enrollSellerFn, activateEnrollmentFn, setEnrollmentStatusFn, resolveLinkReviewFn, resolveSecurityEventFn } from "@/lib/accountSecurity.functions";

type Overview = Awaited<ReturnType<typeof getPromotionOverviewFn>>;
const usd = (c: number) => `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString() : "—");
const LEVEL: Record<string, string> = { low: "bg-muted text-muted-foreground", medium: "bg-amber-500/20 text-amber-500", high: "bg-orange-500/20 text-orange-500", critical: "bg-destructive/20 text-destructive" };
const REASONS: Record<string, string> = { sameDevice: "same device", sameNetwork: "same network", sameVerifiedPhone: "same verified identity", sameEmail: "same email", samePayoutAccount: "same payout account" };
const FAIL: Record<string, string> = { already_enrolled: "This person or business already has the promotion. Logged for review.", not_released: "The promotion is switched off until you approve it.", rules_not_applied: "The new offer rules are not on the database yet, so this seller was not approved. Nothing changed.", not_eligible: "Only eligible enrollments can be started.", already_used: "This promotion already ran; it can't restart." };

function askNote(label: string): string | null {
  const n = window.prompt(label)?.trim() ?? "";
  if (n.length < 5) { toast.error("Please write a short note (5+ characters)"); return null; }
  return n;
}

export function PromotionAbusePanel() {
  const load = useServerFn(getPromotionOverviewFn);
  const enroll = useServerFn(enrollSellerFn);
  const activate = useServerFn(activateEnrollmentFn);
  const setStatus = useServerFn(setEnrollmentStatusFn);
  const resolveLink = useServerFn(resolveLinkReviewFn);
  const resolveEvent = useServerFn(resolveSecurityEventFn);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = () => { setError(false); load().then(setData, () => setError(true)); };
  useEffect(refresh, [load]);

  const run = async (fn: () => Promise<{ ok: boolean; reason?: string; blockers?: string[] }>, success: string) => {
    setBusy(true);
    try { const r = await fn(); if (r.ok) toast.success(success); else toast.error(r.reason === "not_qualified" ? promoBlockerMessage(r.blockers) : FAIL[r.reason ?? ""] ?? "Couldn't save"); refresh(); }
    catch { toast.error("Couldn't save the decision"); } finally { setBusy(false); }
  };

  const openLinks = (data?.links ?? []).filter((l) => l.status === "open");
  const openEvents = (data?.events ?? []).filter((e) => e.status === "open");

  return (
    <section className="space-y-3 rounded-xl bg-card p-3 ring-1 ring-border">
      <div>
        <p className="text-xs font-bold">Intro seller promotion & duplicate accounts</p>
        <p className="text-[11px] text-muted-foreground">{feePct(INTRO_PROMO_RATE)} commission starting with the seller's first paid sale, for at least {INTRO_PROMO_DAYS} days; with fewer than {INTRO_PROMO_MIN_SALES} eligible paid sales after that it continues until the {INTRO_PROMO_MIN_SALES}th. Delivery is not required for the sales count. {usd(INTRO_PROMO_CAP_CENTS)} in delivered sales is the absolute limit. One per verified person or business. Approving a seller does not start the days. A seller approved under earlier terms keeps them. Shared devices or networks only open a review — nobody is banned automatically.</p>
        {data && !data.released && <p className="mt-1 rounded-md bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-500">Switched off: you can enroll sellers, but no one's commission changes until you approve the launch.</p>}
      </div>
      {error && <p className="text-[11px] text-destructive">Couldn't load this section.</p>}

      <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); const n = askNote("Why is this seller eligible?"); if (n) void run(() => enroll({ data: { user: who, note: n } }), "Seller enrolled").then(() => setWho("")); }}>
        <input aria-label="Seller username to enroll" value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username to enroll" className="min-w-0 rounded-lg border bg-background px-2 py-1.5 text-xs" />
        <button disabled={busy || who.trim().length < 2} className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground">Enroll</button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead className="text-muted-foreground"><tr><th className="py-1">Seller</th><th>Status</th><th>Approved</th><th>First sale</th><th>{INTRO_PROMO_DAYS} days end</th><th>Paid sales</th><th>Delivered</th><th>On the way</th><th>Left</th><th /></tr></thead>
          <tbody>
            {data?.enrollments.length === 0 && <tr><td colSpan={10} className="py-3 text-center text-muted-foreground">No enrollments yet.</td></tr>}
            <PagedRecords rows={(data?.enrollments ?? [])} as="tr" label="enrollments">{(page) => page.map((e) => (
              <tr key={e.id} className="border-t border-border">
                <td className="py-1.5">{e.username ? `@${e.username}` : "Deleted account"}{e.linkedAccounts > 0 && <span className="text-muted-foreground"> +{e.linkedAccounts}</span>}</td>
                <td className="capitalize">{e.status.replace(/_/g, " ")}</td>
                <td>{date(e.activatedAt)}</td><td>{date(e.firstSaleAt)}</td><td>{date(e.expiresAt)}</td><td>{e.completedSales == null ? "—" : `${e.completedSales} of ${e.minSales}`}</td>
                <td>{e.deliveredCents == null ? "—" : usd(e.deliveredCents)}</td><td>{e.onTheWayCents == null ? "—" : usd(e.onTheWayCents)}</td><td>{usd(e.remainingCents)}</td>
                <td className="space-x-2 whitespace-nowrap text-right">
                  {e.status === "eligible" && <button disabled={busy} onClick={() => { const n = askNote("Note for approving the offer (the days start with the first paid sale):"); if (n) void run(() => activate({ data: { id: e.id, note: n } }), "Offer approved"); }} className="font-bold text-primary">Approve</button>}
                  {e.status !== "revoked" && <button disabled={busy} onClick={() => { const n = askNote("Why revoke?"); if (n) void run(() => setStatus({ data: { id: e.id, status: "revoked", note: n } }), "Revoked"); }} className="font-bold text-destructive">Revoke</button>}
                  {e.status === "revoked" && !e.activatedAt && <button disabled={busy} onClick={() => { const n = askNote("Why reinstate?"); if (n) void run(() => setStatus({ data: { id: e.id, status: "eligible", note: n } }), "Reinstated"); }} className="font-bold text-primary">Reinstate</button>}
                </td>
              </tr>
            ))}</PagedRecords>
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-[11px] font-bold">Possibly linked accounts ({openLinks.length} open)</p>
          {openLinks.length === 0 && <p className="py-2 text-[11px] text-muted-foreground">Nothing to review.</p>}
          <ul className="space-y-2">
            <PagedRecords rows={openLinks} as="li" label="links">{(page) => page.map((l) => (
              <li key={l.id} className="rounded-lg bg-muted/40 p-2 text-[11px]">
                <p className="font-semibold">@{l.a} ↔ @{l.b} <span className="font-normal text-muted-foreground">· {l.context}</span></p>
                <p className="text-muted-foreground">{l.reasons.map((r) => REASONS[r] ?? r).join(", ")}</p>
                <div className="mt-1 flex gap-2">
                  <button disabled={busy} onClick={() => { const n = askNote("Why is this a false alarm?"); if (n) void run(() => resolveLink({ data: { id: l.id, status: "false_positive", note: n } }), "Marked as false alarm"); }} className="rounded-md bg-muted px-2 py-0.5 font-bold">False alarm</button>
                  <button disabled={busy} onClick={() => { const n = askNote("Why are these the same person?"); if (n) void run(() => resolveLink({ data: { id: l.id, status: "confirmed_duplicate", note: n } }), "Confirmed duplicate"); }} className="rounded-md bg-destructive/15 px-2 py-0.5 font-bold text-destructive">Same person</button>
                </div>
              </li>
            ))}</PagedRecords>
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-bold">Promotion alerts ({openEvents.length} open)</p>
          <p className="text-[11px] text-muted-foreground">Sign-in alerts are reviewed under Security alerts, not here.</p>
          {openEvents.length === 0 && <p className="py-2 text-[11px] text-muted-foreground">No open promotion alerts.</p>}
          <ul className="space-y-2">
            <PagedRecords rows={openEvents} as="li" label="alerts">{(page) => page.map((ev) => (
              <li key={ev.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg bg-muted/40 p-2 text-[11px]">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{ev.username ? `@${ev.username}` : "Member"} · {ev.event.replace(/_/g, " ")}{ev.country ? ` (${ev.country})` : ""}</p>
                  <p className="text-muted-foreground">{new Date(ev.createdAt).toLocaleString()} · <span className={`rounded px-1 ${LEVEL[ev.level] ?? ""}`}>{ev.level}</span></p>
                </div>
                <button disabled={busy} onClick={() => { const n = askNote("Resolution note:"); if (n) void run(() => resolveEvent({ data: { id: ev.id, note: n } }), "Resolved"); }} className="shrink-0 font-bold text-primary">Resolve</button>
              </li>
            ))}</PagedRecords>
          </ul>
        </div>
      </div>

      {(data?.history.length ?? 0) > 0 && (
        <details className="text-[11px]">
          <summary className="cursor-pointer font-bold">Promotion decision history</summary>
          <ul className="mt-1 space-y-1">
            <PagedRecords rows={data!.history} as="li" label="decisions">{(page) => page.map((h) => <li key={h.id} className="text-muted-foreground">{new Date(h.createdAt).toLocaleString()} · {h.action.replace(/_/g, " ")} · {h.username ? `@${h.username}` : "—"} by {h.actor ? `@${h.actor}` : "staff"}{h.note ? ` — ${h.note}` : ""}</li>)}</PagedRecords>
          </ul>
        </details>
      )}
    </section>
  );
}
