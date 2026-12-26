import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from "@tanstack/react-router";
import { STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK } from "@/lib/staffPortalRequest";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Gift } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { callDatabaseStep, databaseStepMessage, isMissingDatabaseStep } from "@/lib/databaseStep";
import { redrawDecisionProblem, redrawReasonLabel } from "@/lib/giveawayRedraw";

export const Route = createFileRoute("/admin/giveaway-redraws")({
  head: () => ({ meta: [{ title: "Giveaway Redraws — Admin" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

type RedrawRequest = {
  id: string; giveaway_id: string; prize_label: string | null; host_id: string; requested_by: string;
  reason_code: string; reason_detail: string; original_winner_username: string | null; status: string;
  decided_as: string | null; decided_at: string | null; decision_note: string | null;
  replacement_winner_username: string | null; eligible_entrants: number | null; created_at: string;
};
type Approver = { user_id: string; revoked_at: string | null };
type Loose = { from: (t: string) => { select: (c: string) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> } } } };
const loose = supabase as unknown as Loose;

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

function Page() {
  const { user, loading: authLoading } = useAuth();
  const [roles, setRoles] = useState<string[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [rows, setRows] = useState<RedrawRequest[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [admins, setAdmins] = useState<{ id: string; username: string }[]>([]);
  const [approvers, setApprovers] = useState<Approver[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const isOwner = !!roles?.includes("owner");
  const isStaff = isOwner || !!roles?.includes("admin");

  useEffect(() => {
    if (authLoading || !user) return;
    supabase.from("user_roles").select("role").eq("user_id", user.id).then(({ data }) => setRoles((data ?? []).map((r) => String(r.role))));
  }, [user, authLoading]);

  const load = useCallback(async () => {
    if (!user) return;
    const res = await loose.from("giveaway_redraw_requests").select("*").order("created_at", { ascending: false }).limit(200);
    if (res.error) { setState("unavailable"); return; }
    setRows((res.data ?? []) as RedrawRequest[]);
    const may = await callDatabaseStep<boolean>("giveaway_redraw_can_approve", { _user_id: user.id });
    setCanDecide(may.data === true);
    const list = await loose.from("giveaway_redraw_approvers").select("user_id, revoked_at").order("granted_at", { ascending: false }).limit(200);
    setApprovers((list.data ?? []) as Approver[]);
    setState("ready");
  }, [user]);

  useEffect(() => { if (isStaff) void load(); }, [isStaff, load]);

  useEffect(() => {
    if (!isOwner) return;
    void (async () => {
      const { data } = await supabase.from("user_roles").select("user_id").eq("role", "admin");
      const ids = [...new Set((data ?? []).map((r) => String(r.user_id)))];
      if (ids.length === 0) return setAdmins([]);
      const { data: people } = await supabase.from("profiles").select("id, username").setHeader(STAFF_PORTAL_HEADER, STAFF_PORTAL_MARK).in("id", ids);
      setAdmins(ids.map((id) => ({ id, username: people?.find((p) => p.id === id)?.username ?? "admin" })));
    })();
  }, [isOwner]);

  async function decide(r: RedrawRequest, approve: boolean) {
    const note = notes[r.id] ?? "";
    const problem = redrawDecisionProblem(note);
    if (problem) return toast.error(problem);
    if (approve && !window.confirm("Approve this redraw? PullBid Live will draw a new winner at random from the other entrants. The original result stays on record.")) return;
    setBusy(r.id);
    const res = await callDatabaseStep<{ ok?: boolean; status?: string; reason?: string; replacement_winner_username?: string | null }>(
      "decide_giveaway_redraw", { _request_id: r.id, _approve: approve, _note: note.trim() });
    setBusy(null);
    if (res.error) return toast.error(isMissingDatabaseStep(res.error) ? "Redraw decisions are not available yet." : databaseStepMessage(res.error, "The decision could not be saved."));
    if (res.data?.ok === false) toast.error("This request was already decided.");
    else if (!approve) toast.success("Request declined — the original winner stands");
    else toast.success(res.data?.replacement_winner_username ? `Approved — new winner @${res.data.replacement_winner_username}` : "Approved — nobody else had entered, so there is no replacement");
    void load();
  }

  async function setApprover(id: string, allowed: boolean) {
    setBusy(id);
    const res = await callDatabaseStep("set_giveaway_redraw_approver", { _user_id: id, _allowed: allowed });
    setBusy(null);
    if (res.error) return toast.error(databaseStepMessage(res.error, "The change could not be saved."));
    toast.success(allowed ? "Admin authorised to approve redraws" : "Authorisation withdrawn");
    void load();
  }

  if (roles && !isStaff) {
    return <AppShell><div className="mx-auto max-w-md p-6 text-center text-sm text-muted-foreground">Admins only.</div></AppShell>;
  }

  const waiting = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");
  const authorised = (id: string) => approvers.some((a) => a.user_id === id && !a.revoked_at);

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <Link to="/admin" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Admin</Link>
        <header className="pb-hero flex items-center gap-3 p-4 sm:p-5">
          <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-highlight/12 text-highlight ring-1 ring-highlight/30"><Gift className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Giveaway Redraws</h1>
            <p className="mt-1 text-sm text-muted-foreground">Hosts can only ask. The Owner or an authorised Admin decides, the new winner is drawn at random, and the original result is kept.</p>
          </div>
        </header>

        {state === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
        {state === "unavailable" && (
          <p role="note" className="rounded-xl border border-border bg-muted p-3 text-sm text-muted-foreground">
            Redraw requests are part of the security update that is waiting for the Owner's approval. Nothing can be requested or decided until it is applied.
          </p>
        )}

        {state === "ready" && (
          <>
            {!canDecide && (
              <p role="note" className="rounded-xl border border-border bg-muted p-3 text-xs text-muted-foreground">
                View only. Redraws are decided by the Owner or an Admin the Owner has authorised.
              </p>
            )}

            <section className="space-y-2">
              <h2 className="text-sm font-bold">Waiting for a decision ({waiting.length})</h2>
              {waiting.length === 0 && <p className="text-sm text-muted-foreground">No requests are waiting.</p>}
              <PagedRecords rows={waiting} as="div" label="requests">{(page) => page.map((r) => (
                <Card key={r.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{r.prize_label ?? "Prize"}</p>
                    <Badge variant="outline">{redrawReasonLabel(r.reason_code)}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">Original winner @{r.original_winner_username ?? "member"} · asked {when(r.created_at)}</p>
                  <p className="rounded-lg bg-muted p-2 text-sm">{r.reason_detail}</p>
                  {canDecide && (
                    <>
                      <label className="block text-xs font-bold" htmlFor={`note-${r.id}`}>Decision note</label>
                      <textarea id={`note-${r.id}`} rows={2} value={notes[r.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value.slice(0, 1000) }))}
                        placeholder="What you checked and why" className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" />
                      <div className="flex gap-2">
                        <Button variant="outline" className="flex-1" disabled={busy === r.id} onClick={() => decide(r, false)}>Decline</Button>
                        <Button className="flex-1" disabled={busy === r.id} onClick={() => decide(r, true)}>Approve and redraw</Button>
                      </div>
                    </>
                  )}
                </Card>
              ))}</PagedRecords>
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-bold">History ({decided.length})</h2>
              {decided.length === 0 && <p className="text-sm text-muted-foreground">No decisions yet.</p>}
              <PagedRecords rows={decided} as="div" label="decisions">{(page) => page.map((r) => (
                <Card key={r.id} className="space-y-1 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{r.prize_label ?? "Prize"}</p>
                    <Badge variant="outline" className="capitalize">{r.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{redrawReasonLabel(r.reason_code)} · asked {when(r.created_at)} · decided {when(r.decided_at)}{r.decided_as ? ` by ${r.decided_as === "owner" ? "the Owner" : r.decided_as === "authorised_admin" ? "an authorised Admin" : "the host"}` : ""}</p>
                  <p>Original winner: @{r.original_winner_username ?? "member"}</p>
                  {r.status === "approved" && <p>New winner: {r.replacement_winner_username ? `@${r.replacement_winner_username}` : "none — nobody else had entered"}{r.eligible_entrants != null ? ` (drawn from ${r.eligible_entrants})` : ""}</p>}
                  <p className="text-xs text-muted-foreground">{r.reason_detail}</p>
                  {r.decision_note && <p className="text-xs">Note: {r.decision_note}</p>}
                </Card>
              ))}</PagedRecords>
            </section>

            {isOwner && (
              <section className="space-y-2">
                <h2 className="text-sm font-bold">Admins who may approve redraws</h2>
                <p className="text-xs text-muted-foreground">Only you can change this. An Admin can never decide a giveaway they hosted, entered or won.</p>
                {admins.length === 0 && <p className="text-sm text-muted-foreground">No Admin accounts found.</p>}
                {admins.map((a) => (
                  <Card key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
                    <p className="min-w-0 truncate text-sm font-semibold">@{a.username}</p>
                    <Button size="sm" variant={authorised(a.id) ? "outline" : "default"} disabled={busy === a.id} onClick={() => setApprover(a.id, !authorised(a.id))}>
                      {authorised(a.id) ? "Withdraw" : "Authorise"}
                    </Button>
                  </Card>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
