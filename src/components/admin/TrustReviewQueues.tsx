import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { PayoutReductionsPanel } from "@/components/admin/PayoutReductionsPanel";
import { getListingReviewQueueFn, decideListingReviewFn, getAppealsQueueFn, decideAppealFn } from "@/lib/trustSafety.functions";

type Listings = Awaited<ReturnType<typeof getListingReviewQueueFn>>;
type Appeals = Awaited<ReturnType<typeof getAppealsQueueFn>>;

export function TrustReviewQueues() {
  const loadL = useServerFn(getListingReviewQueueFn);
  const loadA = useServerFn(getAppealsQueueFn);
  const decideL = useServerFn(decideListingReviewFn);
  const decideA = useServerFn(decideAppealFn);
  const [listings, setListings] = useState<Listings | null>(null);
  const [appeals, setAppeals] = useState<Appeals | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => { loadL().then(setListings, () => setListings([])); loadA().then(setAppeals, () => setAppeals([])); };
  useEffect(refresh, [loadL, loadA]);

  const onListing = async (id: string, approve: boolean) => {
    setBusy(id);
    try { await decideL({ data: { checkId: id, approve } }); toast.success(approve ? "Listing published" : "Listing kept hidden"); refresh(); }
    catch { toast.error("Couldn't save the decision"); } finally { setBusy(null); }
  };
  const onAppeal = async (id: string, approve: boolean) => {
    const note = window.prompt(approve ? "Note to the member (why it's approved):" : "Note to the member (why it's denied):")?.trim() ?? "";
    if (note.length < 5) return toast.error("Please write a short note (5+ characters)");
    setBusy(id);
    try { await decideA({ data: { appealId: id, approve, note } }); toast.success("Decision saved"); refresh(); }
    catch { toast.error("Couldn't save the decision"); } finally { setBusy(null); }
  };

  const pending = (appeals ?? []).filter((a) => a.status === "pending");

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <section className="rounded-xl bg-card p-3 ring-1 ring-border">
        <p className="text-xs font-bold">Listings held for review ({listings?.length ?? "…"})</p>
        <p className="mb-2 text-[11px] text-muted-foreground">Flagged by the automatic safety check. They stay hidden until you decide.</p>
        {listings?.length === 0 && <p className="py-4 text-center text-[11px] text-muted-foreground">Nothing waiting.</p>}
        <ul className="space-y-2">
          <PagedRecords rows={(listings ?? [])} as="li" label="listings">{(page) => page.map((l) => (
            <li key={l.id} className="rounded-lg bg-muted/40 p-2">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{l.title || "Untitled"}</p>
                  <p className="text-[11px] text-muted-foreground">{l.username ? `@${l.username}` : "Unknown seller"} · score {l.riskScore} · {l.verdict}</p>
                </div>
                <Link to="/market/$id" params={{ id: l.listingId }} className="shrink-0 text-[11px] font-bold text-primary">Open</Link>
              </div>
              {l.categories.length > 0 && <p className="mt-1 text-[11px]">{l.categories.join(", ").replace(/_/g, " ")}</p>}
              {l.reasons && <p className="mt-1 text-[11px] text-muted-foreground">{l.reasons}</p>}
              <div className="mt-2 flex gap-2">
                <button disabled={busy === l.id} onClick={() => onListing(l.id, true)} className="rounded-md bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground">Approve & publish</button>
                <button disabled={busy === l.id} onClick={() => onListing(l.id, false)} className="rounded-md bg-destructive/15 px-2 py-1 text-[11px] font-bold text-destructive">Keep hidden</button>
              </div>
            </li>
          ))}</PagedRecords>
        </ul>
      </section>
      <section className="rounded-xl bg-card p-3 ring-1 ring-border">
        <p className="text-xs font-bold">Appeals ({pending.length} pending)</p>
        <p className="mb-2 text-[11px] text-muted-foreground">Approving records your decision; lift a hold or suspension in its own tab so that history stays complete. Approving a payout reduction appeal returns the seller to 100% at once.</p>
        {appeals?.length === 0 && <p className="py-4 text-center text-[11px] text-muted-foreground">No appeals yet.</p>}
        <ul className="space-y-2">
          <PagedRecords rows={(appeals ?? [])} as="li" label="appeals">{(page) => page.map((a) => (
            <li key={a.id} className="rounded-lg bg-muted/40 p-2">
              <p className="text-[11px] text-muted-foreground">{a.username ? `@${a.username}` : "Member"} · {a.kind.replace(/_/g, " ")} · {new Date(a.createdAt).toLocaleDateString()} · <span className="font-bold">{a.status}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-xs">{a.message}</p>
              {a.note && <p className="mt-1 text-[11px] italic text-muted-foreground">Decision: {a.note}</p>}
              {a.status === "pending" && (
                <div className="mt-2 flex gap-2">
                  <button disabled={busy === a.id} onClick={() => onAppeal(a.id, true)} className="rounded-md bg-primary px-2 py-1 text-[11px] font-bold text-primary-foreground">Approve</button>
                  <button disabled={busy === a.id} onClick={() => onAppeal(a.id, false)} className="rounded-md bg-destructive/15 px-2 py-1 text-[11px] font-bold text-destructive">Deny</button>
                </div>
              )}
            </li>
          ))}</PagedRecords>
        </ul>
      </section>
      <PayoutReductionsPanel />
    </div>
  );
}
