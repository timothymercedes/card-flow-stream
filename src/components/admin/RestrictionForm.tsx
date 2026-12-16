// Account restriction form. The account is chosen by searching (or arrives already chosen from the Management search),
// so staff never copy a member ID by hand. Nothing happens until the staff member enters a reason and confirms.
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Ban, Pause, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { searchUsersFn } from "@/lib/moderation.functions";
import { getMemberForActionFn } from "@/lib/managementSearch.functions";
import { cleanSearch } from "@/lib/managementShortcuts";

const DAYS = [1, 3, 7, 14, 30, 90] as const;
const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-hidden focus-visible:border-primary sm:text-sm";
type Found = { id: string; username: string; shop_name?: string | null; full_name?: string | null };

export function RestrictionForm({ memberId, actorId, onDone }: { memberId?: string; actorId: string; onDone: () => void }) {
  const search = useServerFn(searchUsersFn), loadMember = useServerFn(getMemberForActionFn);
  const [chosen, setChosen] = useState<string | null>(memberId ?? null);
  const [words, setWords] = useState(""), [found, setFound] = useState<Found[]>([]), [looking, setLooking] = useState(false);
  const [type, setType] = useState<"suspension" | "ban">("suspension"), [days, setDays] = useState<number>(7), [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
  const req = useRef(0);
  const member = useQuery({ queryKey: ["member-for-action", chosen], enabled: !!chosen, retry: false, staleTime: 0, queryFn: () => loadMember({ data: { memberId: chosen! } }) });
  useEffect(() => {
    const q = cleanSearch(words).replace(/^@+/, ""), id = ++req.current;
    if (q.length < 2 || chosen) { setFound([]); return; }
    setLooking(true);
    const t = window.setTimeout(async () => {
      try { const r = await search({ data: { q, limit: 8 } }); if (id === req.current) setFound(r.rows as Found[]); } catch { if (id === req.current) setFound([]); } finally { if (id === req.current) setLooking(false); }
    }, 220);
    return () => window.clearTimeout(t);
  }, [words, chosen, search]);

  const m = member.data, active = (m?.restrictions ?? []).filter((r) => r.active);
  const isStaff = (m?.staffRoles.length ?? 0) > 0;
  async function apply() {
    if (!m || !reason.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("user_suspensions").insert({ user_id: m.id, username: m.username, type, reason: reason.trim(), by_admin_id: actorId, expires_at: type === "ban" ? null : new Date(Date.now() + days * 86400000).toISOString(), active: true });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(type === "ban" ? `@${m.username} banned` : `@${m.username} suspended for ${days} day${days === 1 ? "" : "s"}`);
    setReason(""); setChosen(null); setWords(""); onDone();
  }

  return (
    <section className="pb-panel space-y-3 p-4" aria-label="Restrict an account" data-testid="restriction-form">
      <h2 className="text-sm font-bold">Restrict an account</h2>
      {!chosen ? (
        <div className="relative">
          <label className="relative block"><span className="sr-only">Find the account</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input className={`${field} h-11 pl-9`} autoComplete="off" placeholder="Search by username, name, store name or member ID" value={words} onChange={(e) => setWords(e.target.value)} /></label>
          {cleanSearch(words).length >= 2 && (
            <ul className="mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-background" data-testid="restriction-suggestions">
              {looking && found.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Searching…</li>}
              {!looking && found.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No account matches.</li>}
              {found.map((f) => <li key={f.id}><button type="button" className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-primary/10" onClick={() => setChosen(f.id)}><span className="font-semibold">@{f.username}</span><span className="text-muted-foreground">{f.full_name ? ` · ${f.full_name}` : ""}{f.shop_name ? ` · ${f.shop_name}` : ""}</span></button></li>)}
            </ul>
          )}
        </div>
      ) : member.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading the account…</p>
        : member.isError || !m ? <div role="alert" className="space-y-2 text-sm"><p className="text-destructive">{member.error instanceof Error ? member.error.message : "This account could not be found."}</p><button type="button" className="min-h-11 rounded-lg border border-border px-4 font-semibold" onClick={() => setChosen(null)}>Choose another account</button></div>
        : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-border bg-background p-3" data-testid="restriction-account">
              <div className="min-w-0 text-sm">
                <p className="truncate font-bold">@{m.username}{m.name ? <span className="font-normal text-muted-foreground"> · {m.name}</span> : null}</p>
                <p className="mt-0.5 break-all text-xs text-muted-foreground">Member ID {m.id}</p>
                <p className="mt-1 text-xs text-muted-foreground">{m.seller ? `Seller${m.store ? ` · ${m.store}` : ""}` : "Member"} · joined {new Date(m.joinedAt).toLocaleDateString()} · open sales to ship: {m.openSales ?? "—"} · purchases on the way: {m.openPurchases ?? "—"}</p>
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"><Link to="/admin" search={{ tab: "mod_users", member: m.id } as never} className="font-semibold text-primary underline">Full account history</Link><Link to="/@{$username}" params={{ username: m.username }} className="font-semibold text-primary underline">Public profile</Link></p>
              </div>
              <button type="button" aria-label="Choose another account" className="flex h-11 w-11 items-center justify-center rounded-lg border border-border" onClick={() => { setChosen(null); setWords(""); }}><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            {isStaff && <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">This is a staff account ({m.staffRoles.join(", ")}). Only the Owner can restrict staff; the database refuses anyone else.</p>}
            {(m.openSales ?? 0) > 0 && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">This seller has {m.openSales} paid order{m.openSales === 1 ? "" : "s"} still to ship or deliver. A restriction does not cancel them; check Orders before and after.</p>}
            <div className="text-xs">
              <p className="font-semibold">Restrictions on this account</p>
              {m.restrictions.length === 0 ? <p className="text-muted-foreground">None recorded.</p> : <ul className="mt-1 space-y-1">{m.restrictions.map((r) => <li key={r.id} className="text-muted-foreground"><span className={r.active ? "font-bold text-destructive" : ""}>{r.active ? "In force" : "Ended"}</span> · {r.type} · {r.expiresAt ? `until ${new Date(r.expiresAt).toLocaleString()}` : "permanent"} · {r.reason}</li>)}</ul>}
              {active.length > 0 && <p className="mt-1 text-muted-foreground">To restore access, use Lift on the restriction in the list below.</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="font-semibold">Restriction</span><select className={`${field} mt-1 h-11`} value={type} onChange={(e) => setType(e.target.value === "ban" ? "ban" : "suspension")}><option value="suspension">Suspension (temporary)</option><option value="ban">Ban (permanent)</option></select></label>
              {type === "suspension" && <label className="block text-sm"><span className="font-semibold">Duration</span><select className={`${field} mt-1 h-11`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{DAYS.map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"}</option>)}</select></label>}
            </div>
            <label className="block text-sm"><span className="font-semibold">Reason</span><textarea className={`${field} mt-1`} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened, and which rule applies" /></label>
            <button type="button" disabled={!reason.trim() || busy} onClick={() => setConfirm(true)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-destructive px-4 text-sm font-bold text-destructive-foreground disabled:opacity-50">
              {type === "ban" ? <Ban className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}{type === "ban" ? "Ban account…" : "Suspend account…"}</button>
          </>
        )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{type === "ban" ? `Ban @${m?.username} permanently?` : `Suspend @${m?.username} for ${days} day${days === 1 ? "" : "s"}?`}</AlertDialogTitle>
            <AlertDialogDescription>Reason: {reason.trim()}. The restriction starts at once and is recorded with your name. It can be lifted from the list below.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel><AlertDialogAction className="min-h-11" onClick={() => void apply()}>{type === "ban" ? "Ban account" : "Suspend account"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
