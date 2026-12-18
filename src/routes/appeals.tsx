import { PageTitle } from "@/components/PageKit";
import { Scale as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { RELIEF_INCIDENT_KINDS } from "@/lib/payoutRestriction";
import { getMyRestrictionsFn } from "@/lib/trustSafety.functions";

export const Route = createFileRoute("/appeals")({
  head: () => ({ meta: [{ title: "Appeals — PullBid Live" }, { name: "robots", content: "noindex" }] }),
  component: AppealsPage,
});

type Data = Awaited<ReturnType<typeof getMyRestrictionsFn>>;

function AppealsPage() {
  const { user } = useAuth();
  const load = useServerFn(getMyRestrictionsFn);
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<{ kind: string; ref: string | null } | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const refresh = () => { load().then(setData, () => setData({ protectedUntil: null, protectionReview: null, items: [], appeals: [] })); };
  useEffect(() => { if (user) refresh(); }, [user]);

  const pendingFor = (kind: string, ref: string | null) => data?.appeals.some((a) => a.status === "pending" && a.restriction_kind === kind && (a.restriction_ref ?? null) === ref);

  const submit = async () => {
    if (!user || !draft) return;
    if (message.trim().length < 20) return toast.error("Please explain in at least 20 characters");
    setSending(true);
    const { error } = await supabase.from("restriction_appeals").insert({ user_id: user.id, restriction_kind: draft.kind, restriction_ref: draft.ref, message: message.trim() });
    setSending(false);
    if (error) return toast.error(/duplicate|unique/i.test(error.message) ? "You already have an appeal waiting for this." : "Couldn't send your appeal. Please try again.");
    toast.success("Appeal sent. A person on our team will review it.");
    setDraft(null); setMessage(""); refresh();
  };

  if (!user) return <AppShell><div className="p-6 text-center text-sm">Please <Link to="/auth" search={{ returnTo: "/appeals" }} className="font-bold text-primary">sign in</Link> to see your appeals.</div></AppShell>;

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-5 p-4">
        <div className="pb-hero p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="primary" title={<>Appeals</>} subtitle={<>If something on your account was limited, tell us what happened. A real person reviews every appeal — nothing is decided automatically.</>} />
        </div>
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Current limits on your account</h2>
          {!data && <p className="text-xs text-muted-foreground">Loading…</p>}
          {data?.items.length === 0 && <p className="pb-panel p-4 text-sm ring-1 ring-border">Your account has no active limits. 🎉</p>}
          {data?.protectedUntil && (
            <div data-testid="payout-protection" className="pb-panel p-3 ring-1 ring-border">
              <p className="text-sm font-semibold">Payout share protected at 100% until {new Date(data.protectedUntil).toLocaleDateString()}</p>
              <p className="text-xs text-muted-foreground">Your appeal was approved, so the earlier reduction is not applied again during these 30 days. Staff may end this early only after a documented review of a serious new incident. You would be told the reason and could appeal.</p>
            </div>
          )}
          {data?.protectionReview && (
            <div data-testid="payout-protection-review" className="pb-panel p-3 ring-1 ring-border">
              <p className="text-sm font-semibold">Your 30-day payout protection ended early on {new Date(data.protectionReview.recordedAt).toLocaleDateString()}</p>
              <p className="text-xs text-muted-foreground">Staff recorded a documented review of a new incident: {RELIEF_INCIDENT_KINDS.find((k) => k.id === data.protectionReview!.kind)?.label ?? "Serious incident"}, dated {new Date(data.protectionReview.incidentAt).toLocaleDateString()}. {data.protectionReview.note}</p>
              <p className="text-[11px] text-muted-foreground">Your current record now decides your payout share. If it is reduced, the reduction is listed here and you can appeal it.</p>
            </div>
          )}
          {data?.items.map((it) => (
            <div key={it.kind + it.ref} className="pb-panel p-3 ring-1 ring-border">
              <p className="text-sm font-semibold">{it.label}</p>
              {it.detail && <p className="text-xs text-muted-foreground">{it.detail}</p>}
              <p className="text-[11px] text-muted-foreground">Since {new Date(it.since).toLocaleDateString()}</p>
              {pendingFor(it.kind, it.ref) ? <p className="mt-2 text-xs font-semibold text-primary">Appeal under review</p> : (
                <button onClick={() => setDraft({ kind: it.kind, ref: it.ref })} className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">Appeal this</button>
              )}
            </div>
          ))}
          <button onClick={() => setDraft({ kind: "other", ref: null })} className="text-xs font-semibold text-primary">Something else? Send a general appeal</button>
        </section>
        {draft && (
          <section className="space-y-2 pb-panel p-3 ring-1 ring-primary">
            <label htmlFor="appeal-msg" className="text-sm font-bold">Your appeal</label>
            <textarea id="appeal-msg" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={5} className="w-full rounded-lg border bg-background p-2 text-sm" placeholder="Explain what happened and why you think this should change." />
            <div className="flex gap-2">
              <button disabled={sending} onClick={submit} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">{sending ? "Sending…" : "Send appeal"}</button>
              <button onClick={() => setDraft(null)} className="rounded-lg bg-muted px-3 py-1.5 text-xs font-bold">Cancel</button>
            </div>
          </section>
        )}
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Your appeal history</h2>
          {data?.appeals.length === 0 && <p className="text-xs text-muted-foreground">No appeals yet.</p>}
          {data?.appeals.map((a) => (
            <div key={a.id} className="pb-panel p-3 ring-1 ring-border">
              <p className="text-[11px] text-muted-foreground">{new Date(a.created_at).toLocaleDateString()} · {a.restriction_kind.replace(/_/g, " ")} · <span className="font-bold capitalize">{a.status}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{a.message}</p>
              {a.decision_note && <p className="mt-1 text-xs text-muted-foreground">Team response: {a.decision_note}</p>}
            </div>
          ))}
        </section>
      </div>
    </AppShell>
  );
}
