import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Clock, Coffee, LogIn, LogOut, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useStaffHours } from "@/hooks/useStaffHours";
import { TIME_STATUS_KEY } from "@/components/admin/StaffActivityReporter";
import { OwnerTimesheetsPanel } from "@/components/admin/OwnerTimesheetsPanel";
import { PersonalTimeDashboard } from "@/components/admin/PersonalTimeDashboard";
import type { ClockState } from "@/components/admin/TimeDashboardParts";
import { decideOwnerCorrection, getReviewQueue, getTimesheetStatus, timesheetAction } from "@/lib/staffTimesheet.functions";
import { CorrectionDecision, CorrectionHistoryRow } from "@/components/admin/TimeCorrectionCards";
import { monthFirstDay, shiftMonth, type Person } from "@/lib/staffTimesheet";
import { monitoringNotice } from "@/lib/staffIdle";
import { NoticeText } from "@/components/admin/IdleTimeParts";
import { easternDate } from "@/lib/easternReporting";
import type { ActivitySettings } from "@/lib/staffTimesheet";

export const Route = createFileRoute("/admin_/timesheet")({
  component: TimesheetPage,
  head: () => ({ meta: [{ title: "Staff Time Tracking — PullBid Live" }, { name: "description", content: "Your private staff shifts, breaks and correction requests on PullBid Live." }, { property: "og:title", content: "Staff Time Tracking — PullBid Live" }, { property: "og:description", content: "Private staff time records and correction requests." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

/** The notice for the version the database asks people to acknowledge; an unknown newer version is never shown as an older one. */
export function MonitoringNotice({ version, threshold, settings }: { version?: number | undefined; threshold?: number | undefined; settings?: ActivitySettings | undefined }) {
  const notice = monitoringNotice(version, threshold, settings);
  return notice ? <NoticeText notice={notice} /> : <p role="alert" className="text-sm">The monitoring notice was updated. Reload this page to read the current version.</p>;
}
const useNow = (ms: number) => { const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]); return now; };

/** Shown only to an Admin the Owner appointed: the Owner's own correction requests, and nothing else. */
function ReviewQueue() {
  const load = useServerFn(getReviewQueue), decide = useServerFn(decideOwnerCorrection);
  const q = useQuery({ queryKey: ["time-review-queue"], queryFn: () => load(), staleTime: 0, gcTime: 0, retry: false });
  if (q.isPending) return null;
  if (q.isError || q.data.error) return <p role="alert" className="text-sm text-destructive">{q.data?.error ?? "The review list could not be loaded."}</p>;
  const waiting = q.data.corrections.filter((c) => c.status === "pending"), decided = q.data.corrections.filter((c) => c.status !== "pending");
  return (
    <section data-testid="review-queue" className="pb-panel p-4 sm:p-5">
      <h2 className="text-base font-black sm:text-lg">Owner corrections for your independent review <span className="text-muted-foreground">({waiting.length})</span></h2>
      <p className="mt-1 text-xs text-muted-foreground">The Owner cannot decide their own corrections, so you do. You see only these requests, not the Owner's timesheet. Approving never erases the times first recorded.</p>
      {waiting.length ? <ul className="divide-y divide-border">{waiting.map((c) => <CorrectionDecision key={c.id} c={c} decide={decide} onDone={() => void q.refetch()} />)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Nothing waiting.</p>}
      {!!decided.length && <ul className="mt-2 divide-y divide-border border-t border-border">{decided.map((c) => <CorrectionHistoryRow key={c.id} c={c} />)}</ul>}
    </section>
  );
}

function TimesheetPage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const now = useNow(30_000);
  const status = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 0, retry: false });
  const act = useServerFn(timesheetAction);
  const s = status.data;
  const ready = !!s && s.installed && s.is_staff && !!s.acknowledged;
  const today = easternDate(new Date(now));
  // Same request the dashboard makes, so the signed-in account's own name and picture arrive with its hours.
  const me = useStaffHours("mine", monthFirstDay(shiftMonth(today.slice(0, 7), -12)), today, ready);
  const [agree, setAgree] = useState(false), [busy, setBusy] = useState(false), [view, setView] = useState<"mine" | "team">("mine");
  // The version acknowledged is always the one whose text is on screen.
  const noticeVersion = s?.installed ? s.policy_version ?? 1 : 1, noticeThreshold = s?.installed ? s.idle_threshold_seconds : undefined, noticeSettings = s?.installed ? s.activity_settings : undefined;
  const noticeKnown = !!monitoringNotice(noticeVersion, noticeThreshold, noticeSettings);
  const run = async (action: "acknowledge" | "clock_in" | "clock_out" | "break_start" | "break_end", done: string) => {
    if (busy) return; setBusy(true);
    try {
      const res = await act({ data: action === "acknowledge" ? { action, version: noticeVersion } : { action } });
      if (res.ok) toast.success(done); else toast.error(res.error ?? "That could not be saved. Nothing was changed.");
    } catch { toast.error("That could not be saved. Check your connection and try again."); }
    finally { setBusy(false); await Promise.all([qc.invalidateQueries({ queryKey: TIME_STATUS_KEY(user?.id) }), qc.invalidateQueries({ queryKey: ["staff-hours"] }), qc.invalidateQueries({ queryKey: ["staff-shift-list"] })]); }
  };

  const body = (() => {
    if (loading || (user && status.isPending)) return <p role="status" className="text-sm text-muted-foreground">Loading your timesheet…</p>;
    if (!user) return <p role="alert" className="text-sm">Sign in with your staff account. <Link to="/auth" search={{ returnTo: "/admin/timesheet" }} className="font-bold text-primary">Sign in</Link></p>;
    if (status.isError || !s) return <div role="alert" className="space-y-2 text-sm"><p>Your timesheet could not be loaded.</p><Button variant="outline" className="min-h-11" onClick={() => void status.refetch()}>Try again</Button></div>;
    if (!s.installed) return (
      <div className="space-y-4">
        <p role="status" data-testid="timesheet-off" className="pb-panel p-4 text-sm"><strong>Timesheets are not switched on yet.</strong> They need new database records that are waiting for the Owner's approval. Nothing is being recorded.</p>
        <section className="pb-panel p-4"><h2 className="mb-2 font-bold">How it will work</h2><MonitoringNotice /></section>
      </div>
    );
    if (!s.is_staff) return <p role="alert" className="text-sm text-muted-foreground">Staff access required.</p>;
    const notice = (
      <section data-testid="monitoring-notice" className="pb-panel max-w-3xl space-y-4 p-4 sm:p-5">
        <h2 className="text-lg font-black">{noticeVersion > 1 ? "The monitoring notice was updated: please read it before your next clock-in" : "Before your first clock-in"}</h2>
        {noticeVersion > 1 && <p className="text-sm font-semibold">Idle tracking has been added. This notice explains exactly what is detected and how idle time is calculated.</p>}
        <MonitoringNotice version={noticeVersion} threshold={noticeThreshold} settings={noticeSettings} />
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-5 w-5 accent-primary" />I have read and understand what is and is not recorded.</label>
        <Button className="min-h-11" disabled={!agree || busy || !noticeKnown} onClick={() => void run("acknowledge", "Thank you. You can clock in now.")}>Acknowledge</Button>
      </section>
    );
    const shift = s.shift ?? null, onBreak = !!shift?.break_started_at;
    const state: ClockState = !shift ? "out" : onBreak ? "break" : "in";
    const found = me.data?.people.find((p) => p.id === user.id);
    const person: Person = { id: user.id, username: found?.username ?? null, name: found?.name ?? (found ? null : "Your timesheet"), avatar_url: found?.avatar_url ?? null, role: s.role ?? null };
    const clock = (
      <div data-testid="clock-card" className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy || !!shift} onClick={() => void run("clock_in", "You are clocked in.")}><LogIn className="h-4 w-4" />Clock in</Button>
        {onBreak ? <Button variant="outline" className="min-h-11 border-primary/60 text-primary" disabled={busy} onClick={() => void run("break_end", "Welcome back. Break ended.")}><Coffee className="h-4 w-4" />End break</Button>
          : <Button variant="outline" className="min-h-11 border-primary/60 text-primary" disabled={busy || !shift} onClick={() => void run("break_start", "Break started. Nothing is recorded during a break.")}><Coffee className="h-4 w-4" />Start break</Button>}
        <Button variant="outline" className="min-h-11" disabled={busy || !shift} onClick={() => void run("clock_out", "You are clocked out.")}><LogOut className="h-4 w-4" />Clock out</Button>
      </div>
    );
    return (
      <div className="space-y-4 sm:space-y-5">
        {s.is_owner && (
          <div role="group" aria-label="Choose a view" className="flex flex-wrap gap-2">
            <button type="button" className="pb-chip" aria-pressed={view === "mine"} onClick={() => setView("mine")}><Clock className="h-4 w-4" />My timesheet</button>
            <button type="button" className="pb-chip" aria-pressed={view === "team"} onClick={() => setView("team")}><Users className="h-4 w-4" />Team timesheets</button>
          </div>
        )}
        {s.is_owner && view === "team" ? <OwnerTimesheetsPanel /> : !s.acknowledged ? <>{notice}{shift && clock}</> : <>
          <PersonalTimeDashboard scope="mine" person={person} you={false} state={state} since={onBreak ? shift?.break_started_at ?? null : shift?.clock_in ?? null} ownerPerson={!!s.is_owner} now={now} clock={clock} canCorrect
            extra={<>
              {s.is_owner && s.has_reviewer === false && <p role="status" className="pb-panel p-4 text-sm font-semibold">No independent reviewer is appointed, so corrections to your own hours will wait until you appoint one under Team timesheets.</p>}
              {s.is_reviewer && <ReviewQueue />}
            </>} />
          <details className="pb-panel p-4"><summary className="min-h-11 cursor-pointer font-bold leading-[2.75rem]">What is and is not recorded</summary><div className="mt-2"><MonitoringNotice version={noticeVersion} threshold={noticeThreshold} settings={noticeSettings} /></div></details>
        </>}
      </div>
    );
  })();

  return <AppShell><section className="mx-auto max-w-7xl space-y-4 px-4 py-6">
    <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3"><span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/30"><Clock className="h-6 w-6" /></span>
      <div className="min-w-0"><h1 className="text-2xl font-black leading-tight sm:text-3xl">Staff Time Tracking</h1><p className="text-sm text-muted-foreground">Daily attendance, weekly hours and monthly trends</p></div></header>
    {body}</section></AppShell>;
}
