// The public Founder Program enrollment page body. Visitors see what the program is and whether applications are open; a signed-in
// member can apply, see their application status, answer an Owner invitation or go to their dashboard. Applying grants nothing:
// only the Owner's approval makes someone a Founder.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gem, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { answerFounderInviteFn, applyFounderFn, getFounderProgramStatusFn, getMyFounderFn, withdrawFounderApplicationFn } from "@/lib/founderProgram.functions";
import { APPLICATION_STATUS_LABEL } from "@/lib/founderEnrollment";
import { printPlainText } from "@/lib/printText";
import { dateOnly, Empty, Section, Stat } from "./founderUi";

export function FounderJoin() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const status = useServerFn(getFounderProgramStatusFn), mine = useServerFn(getMyFounderFn), apply = useServerFn(applyFounderFn), answer = useServerFn(answerFounderInviteFn), withdraw = useServerFn(withdrawFounderApplicationFn);
  const s = useQuery({ queryKey: ["founder-status"], queryFn: () => status() });
  const me = useQuery({ queryKey: ["founder-me", user?.id], queryFn: () => mine(), enabled: !loading && !!user?.id });
  const [agree, setAgree] = useState(false), [message, setMessage] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["founder-me", user?.id] }); void qc.invalidateQueries({ queryKey: ["founder-status"] }); };
  const fail = (e: Error) => toast.error(e.message);
  const applyM = useMutation({ mutationFn: (version: number | null) => apply({ data: { message, agreementVersion: version } }), onSuccess: (r) => { if (r.ok) toast.success(r.status === "waitlisted" ? "You are on the waitlist" : "Application sent to the Owner"); else toast.error(r.message); refresh(); }, onError: fail });
  const answerM = useMutation({ mutationFn: (v: { accept: boolean; version: number | null }) => answer({ data: { accept: v.accept, agreementVersion: v.version } }), onSuccess: (r) => { if (r.ok) toast.success(r.declined ? "Invitation declined" : `Welcome, Founder #${r.number}`); else toast.error(r.message); refresh(); }, onError: fail });
  const withdrawM = useMutation({ mutationFn: () => withdraw(), onSuccess: (r) => { if (r.ok) toast.success("Application withdrawn"); else toast.error(r.message); refresh(); }, onError: fail });

  if (s.isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Loading the Founder Program…</p>;
  if (s.isError) return <div role="alert" className="py-6 text-center"><p>The Founder Program could not be loaded.</p><Button variant="outline" onClick={() => void s.refetch()}>Try again</Button></div>;
  const st = s.data;
  if (!st || !st.installed) return <Empty>The Founder Program is not available right now.</Empty>;
  const terms = st.terms, d = me.data && me.data.installed ? me.data : null, app = d?.application ?? null, founder = d?.founder ?? null;
  const open = app && (app.status === "pending" || app.status === "waitlisted"), invited = app?.status === "invited";
  const Terms = terms ? (
    <div className="space-y-2">
      <p className="text-sm font-bold">{terms.title} (version {terms.version})</p>
      <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm" tabIndex={0} aria-label="Founder Program agreement">{terms.body}</div>
      <Button type="button" variant="outline" size="sm" onClick={() => { if (!printPlainText(`${terms.title} (version ${terms.version})`, terms.body, "PullBid Live Founder Program agreement. Keep this copy for your records.")) toast.error("Your browser blocked the print window. Allow pop-ups for this site and try again."); }}>Print or save a copy</Button>
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" /><span>I have read and accept the Founder Program agreement.</span></label>
    </div>
  ) : <p className="text-sm text-muted-foreground">The Founder Program agreement has not been published yet. You will be asked to read and accept it when it is.</p>;
  return (
    <div className="space-y-4" data-testid="founder-join">
      <Section title="How it works" about="Founders are recognized members who help PullBid Live grow.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Applications" value={st.enrollmentOpen ? "Open" : "Closed"} tone={st.enrollmentOpen ? "good" : undefined} />
          <Stat label="Places left" value={st.unlimited ? "No limit" : st.spotsLeft.toLocaleString()} />
          <Stat label="Decided by" value="The Owner" note="Every application is reviewed personally" />
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Apply with your PullBid Live account. New here? Create a free account first, then come back to this page.</li>
          <li>Applying does not make you a Founder. You become one only when the Owner approves your application.</li>
          <li>Approved Founders receive a Founder badge, a permanent personal referral link and a private dashboard.</li>
          <li>Each person can hold one place. Accounts must be in good standing with a confirmed email address.</li>
        </ul>
      </Section>

      {loading ? null : !user ? (
        <Section title="Apply" about="Sign in or create an account to apply.">
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link to="/auth" search={{ returnTo: "/founders/join", mode: "signup" } as never}>Create an account</Link></Button>
            <Button asChild variant="outline"><Link to="/auth" search={{ returnTo: "/founders/join", mode: "signin" } as never}>Sign in</Link></Button>
          </div>
          {Terms}
        </Section>
      ) : me.isError ? <div role="alert"><p>Your Founder status could not be loaded. Your records are still saved.</p><Button variant="outline" onClick={() => void me.refetch()}>Try again</Button></div> : me.isLoading ? <p className="py-6 text-center text-sm text-muted-foreground">Checking your status…</p> : founder ? (
        <Section title={founder.removed ? "You are no longer in the Founder Program" : `You are Founder #${founder.number}`} about={founder.removed ? "Your history is kept. You can ask a question from your dashboard." : "Your dashboard has your referral link, referrals and earnings."}>
          <Button asChild><Link to="/founders"><Gem />Open my Founder dashboard</Link></Button>
        </Section>
      ) : invited ? (
        <Section title={app?.legendary ? "You are invited as a Legendary Founder" : "You are invited to the Founder Program"} about="The Owner invited you personally. Accept to become a Founder now, or decline.">
          {Terms}
          <div className="flex flex-wrap gap-2">
            <Button disabled={answerM.isPending || !terms || !agree} onClick={() => answerM.mutate({ accept: true, version: terms?.version ?? null })}>{answerM.isPending ? <Loader2 className="animate-spin" /> : <Gem />}Accept the invitation</Button>
            <Button variant="outline" disabled={answerM.isPending} onClick={() => answerM.mutate({ accept: false, version: null })}>Decline</Button>
          </div>
        </Section>
      ) : open ? (
        <Section title="Your application" about={`Sent ${dateOnly(app?.submittedAt)}.`}>
          <p role="status" className="rounded-lg border border-border bg-background p-3 text-sm font-semibold" data-testid="founder-application-status">{APPLICATION_STATUS_LABEL[app!.status]}</p>
          <p className="text-sm text-muted-foreground">You will get a notification when the Owner decides. Nothing else is needed from you.</p>
          <Button variant="outline" disabled={withdrawM.isPending} onClick={() => withdrawM.mutate()}>Withdraw my application</Button>
        </Section>
      ) : (
        <Section title="Apply" about={st.enrollmentOpen ? (st.spotsLeft === 0 && !st.unlimited ? "The program is at its limit, so a new application joins the waitlist." : "Tell the Owner a little about yourself. It takes a minute.") : "Applications are closed right now."}>
          {app ? <p role="status" className="rounded-lg border border-border bg-background p-3 text-sm" data-testid="founder-application-status">Your last application: <span className="font-semibold">{APPLICATION_STATUS_LABEL[app.status]}</span>{app.decidedAt ? ` on ${dateOnly(app.decidedAt)}` : ""}.{app.status === "rejected" ? " You can apply again 30 days after that decision." : ""}</p> : null}
          {st.enrollmentOpen ? (
            <>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={4} placeholder="Why would you like to be a Founder? What do you collect, sell or stream? (optional)" aria-label="Message to the Owner" />
              {Terms}
              <Button disabled={applyM.isPending || !terms || !agree} onClick={() => applyM.mutate(terms?.version ?? null)}>{applyM.isPending ? <Loader2 className="animate-spin" /> : <Gem />}Send my application</Button>
            </>
          ) : <Empty>Check back soon. If the Owner invites you, the invitation appears here.</Empty>}
        </Section>
      )}
    </div>
  );
}
