import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getTicketCaseFn, ticketStepFn } from "@/lib/ticketCases.functions";
import { TICKET_REASON_REQUIRED, TICKET_STAGE_LABEL, memberWaitingSeconds, ticketActionProblem, ticketNumber, ticketTimeline, type TicketAction } from "@/lib/ticketCases";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const span = (seconds: number) => (seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : seconds < 86_400 ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 86_400)} d`);
const STEP_LABEL: Record<TicketAction, string> = { assign_me: "Assign to me", release: "Release", escalate: "Escalate", resolve: "Resolve", close: "Close", reopen: "Reopen", note: "Add internal note" };
const STEPS: readonly TicketAction[] = ["assign_me", "release", "escalate", "resolve", "close", "reopen"];

/**
 * One support ticket as a case: its number, stage, holder, how long the member has waited, what is already on record
 * about the member, and the full activity timeline. Every step is checked again on the server and recorded;
 * deciding steps need a written reason, and staff who are part of the case cannot act on it.
 */
export function TicketCasePanel({ ticketId, onChanged }: { ticketId: string; onChanged?: () => void }) {
  const load = useServerFn(getTicketCaseFn), step = useServerFn(ticketStepFn);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["ticket-case", ticketId], queryFn: () => load({ data: { ticketId } }), staleTime: 15_000, retry: false });
  const [chosen, setChosen] = useState<TicketAction | null>(null);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { setChosen(null); setNote(""); }, [ticketId]);
  const run = useMutation({
    mutationFn: (input: { action: TicketAction; note: string }) => step({ data: { ticketId, action: input.action, note: input.note } }),
    onSuccess: () => { toast.success("Recorded."); setChosen(null); setNote(""); void client.invalidateQueries({ queryKey: ["ticket-case", ticketId] }); void client.invalidateQueries({ queryKey: ["ticket-cases"] }); onChanged?.(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "That step could not be completed."),
  });
  if (q.isPending) return <p role="status" className="border-b border-border p-3 text-xs text-muted-foreground">Loading the case…</p>;
  if (q.isError || !q.data) return <div role="alert" className="border-b border-border p-3 text-xs"><p>The case details couldn’t load.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void q.refetch()}>Try again</Button></div>;
  const c = q.data, name = (id: string | null) => (id ? (c.names[id] ? `@${c.names[id]}` : `Member ${id.slice(0, 8)}`) : "—");
  const waiting = memberWaitingSeconds(c.ticket, c.messages, now);
  const problemOf = (action: TicketAction, text = "A reason long enough to pass the length rule") => ticketActionProblem(c.viewer, c.ticket, c.state, action, text);
  const conflict = c.viewer.id === c.ticket.user_id || c.viewer.id === c.ticket.reported_user_id;
  const timeline = ticketTimeline(c.ticket, c.messages, c.log);
  const needsReason = chosen ? TICKET_REASON_REQUIRED.includes(chosen) : false;
  const typedProblem = chosen ? ticketActionProblem(c.viewer, c.ticket, c.state, chosen, note) : null;
  return (
    <section className="space-y-3 border-b border-border p-3 text-sm" data-testid="ticket-case" aria-label="Case details">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Case number</dt><dd className="font-semibold">{ticketNumber(c.ticket.id)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Stage</dt><dd className="font-semibold">{TICKET_STAGE_LABEL[c.stage]}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Assigned to</dt><dd className="font-semibold">{c.state.assigneeId ? (c.state.assigneeId === c.viewer.id ? "You" : name(c.state.assigneeId)) : "Nobody yet"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Member waiting</dt><dd className="font-semibold">{waiting === null ? "—" : span(waiting)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Submitted</dt><dd>{when(c.ticket.created_at)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Member</dt><dd className="truncate">{name(c.ticket.user_id)}{c.member ? ` · joined ${new Date(c.member.created_at).toLocaleDateString()}` : ""}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Verification</dt><dd className="capitalize">{c.member?.verification_status?.replace(/_/g, " ") ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Reported member</dt><dd className="truncate">{name(c.ticket.reported_user_id)}</dd></div>
      </dl>
      <details className="rounded-lg border border-border p-2">
        <summary className="cursor-pointer text-xs font-semibold">On record for this member: {c.restrictions.length} active {c.restrictions.length === 1 ? "restriction" : "restrictions"} · {c.reportsAboutMember} {c.reportsAboutMember === 1 ? "report" : "reports"} about them · {c.otherTickets.length} other {c.otherTickets.length === 1 ? "ticket" : "tickets"}{c.order ? " · linked order" : ""}</summary>
        <div className="mt-2 space-y-2 text-xs">
          {c.order && <p>Linked order {c.order.order_number ?? c.order.id.slice(0, 8)}: {c.order.status ?? "—"} · payment {c.order.payment_status ?? "—"} · placed {when(c.order.created_at)}</p>}
          {c.restrictions.map((r) => <p key={r.id}>{r.type === "ban" ? "Ban" : "Suspension"} since {when(r.created_at)}{r.expires_at ? ` until ${when(r.expires_at)}` : ""}: {r.reason ?? "no reason recorded"}</p>)}
          {c.otherTickets.map((t) => <p key={t.id}>{ticketNumber(t.id)} · {t.subject} · {t.status} · {when(t.created_at)}</p>)}
          {!c.order && !c.restrictions.length && !c.otherTickets.length && <p className="text-muted-foreground">Nothing else is on record.</p>}
        </div>
      </details>
      <details className="rounded-lg border border-border p-2" data-testid="ticket-timeline">
        <summary className="cursor-pointer text-xs font-semibold">Activity timeline ({timeline.length})</summary>
        <ol className="mt-2 max-h-56 space-y-1.5 overflow-y-auto text-xs">
          {timeline.map((e, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
              <span className="min-w-0 break-words"><span className="font-semibold">{e.kind === "note" ? "Internal note" : e.kind === "member" ? "Member" : e.kind === "staff" ? "Staff reply" : e.kind === "opened" ? "Opened" : "Step"}</span> · {name(e.who)} — {e.text}</span>
              <time dateTime={e.at} className="shrink-0 text-muted-foreground">{when(e.at)}</time>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-[11px] text-muted-foreground">Internal notes are visible to staff only and are never shown to the member.</p>
      </details>
      {conflict ? <p role="status" className="rounded-lg bg-warning/15 p-2 text-xs font-semibold">You are part of this case, so another staff member must handle it.</p> : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {STEPS.map((s) => (
              <Button key={s} size="sm" variant={chosen === s ? "default" : "outline"} className="min-h-11" disabled={run.isPending || !!problemOf(s)}
                onClick={() => (TICKET_REASON_REQUIRED.includes(s) ? setChosen(chosen === s ? null : s) : run.mutate({ action: s, note: "" }))}>{STEP_LABEL[s]}</Button>
            ))}
            <Button size="sm" variant={chosen === "note" ? "default" : "outline"} className="min-h-11" onClick={() => setChosen(chosen === "note" ? null : "note")}>{STEP_LABEL.note}</Button>
          </div>
          {STEPS.some((s) => problemOf(s)) && (
            <ul className="space-y-0.5 text-xs text-muted-foreground" data-testid="ticket-steps-unavailable">
              {STEPS.flatMap((s) => { const why = problemOf(s); return why ? [<li key={s}><span className="font-semibold">{STEP_LABEL[s]}:</span> {why}</li>] : []; })}
            </ul>
          )}
          {chosen && (
            <div className="space-y-2 rounded-lg bg-muted p-3">
              <label className="block"><span className="mb-1 block text-xs font-semibold">{chosen === "note" ? "Internal note (staff only)" : `Reason to ${STEP_LABEL[chosen].toLowerCase()} (required, kept on record)`}</span>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} className="w-full rounded-lg border border-border bg-background p-2 text-sm outline-hidden focus-visible:border-primary" /></label>
              {needsReason && typedProblem && note.trim().length > 0 && <p className="text-xs text-muted-foreground">{typedProblem}</p>}
              <Button size="sm" className="min-h-11" disabled={!!typedProblem || run.isPending} onClick={() => run.mutate({ action: chosen, note })}>{run.isPending ? "Saving…" : chosen === "note" ? "Save note" : `Confirm: ${STEP_LABEL[chosen]}`}</Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
