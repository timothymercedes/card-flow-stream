import { PagedRecords } from '@/components/admin/ManagementKit';
import { GroupSizeLimit } from "@/components/messaging/GroupInbox";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/PageKit";
import { clock } from "@/lib/privateCall";

export const Route = createFileRoute("/admin/communications")({
  head: () => ({ meta: [{ title: "Communication Management — Admin" }, { name: "description", content: "Private calling usage, limits, reports and restrictions." }, { property: "og:title", content: "Communication Management — Admin" }, { property: "og:description", content: "Private calling usage, limits, reports and restrictions." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

const db = supabase as any;
type Settings = { calling_enabled: boolean; allow_video: boolean; allow_group: boolean; require_verified: boolean; max_minutes: number; cooldown_minutes: number; max_participants: number; max_simultaneous_calls: number };
type Overview = {
  is_owner: boolean; settings: Settings; active_calls: number; connected_people: number; voice_calls: number; video_calls: number; group_calls: number;
  connected_calls: number; unanswered_calls: number; average_seconds: number; failed_connections: number; technical_errors: number; estimated_megabytes: number;
  open_reports: { id: number; created_at: string; reason: string; reporter: string | null; reported: string | null; reported_id: string }[];
  restrictions: { id: number; user_id: string; username: string | null; until: string | null; reason: string; created_at: string }[];
  changes: { id: number; changed_at: string; by: string | null; before: Record<string, unknown>; after: Record<string, unknown> }[];
};
const FREE_GB = 1000, DOLLARS_PER_GB = 0.05;
const LABELS: Record<string, string> = { calling_enabled: "Calling available", allow_video: "Video calls", allow_group: "Group calls and adding people", require_verified: "Verified members only", max_minutes: "Call length (minutes)", cooldown_minutes: "Cooldown (minutes)", max_participants: "People per call", max_simultaneous_calls: "Calls at the same time" };

function Page() {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [denied, setDenied] = useState(false);
  const [form, setForm] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [who, setWho] = useState(""); const [hours, setHours] = useState("24"); const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const { data: overview, error } = await db.rpc("private_call_overview");
    if (error) { setDenied(true); return; }
    setData(overview as Overview); setForm(f => f ?? (overview as Overview).settings);
  }, []);
  useEffect(() => { if (user) void load(); }, [load, user?.id]);
  useEffect(() => { const timer = window.setInterval(() => { void load(); }, 30_000); return () => window.clearInterval(timer); }, [load]);

  async function save() {
    if (!form) return;
    setSaving(true);
    const { data: saved, error } = await db.rpc("owner_set_private_call_settings", { _calling_enabled: form.calling_enabled, _allow_video: form.allow_video, _allow_group: form.allow_group,
      _require_verified: form.require_verified, _max_minutes: form.max_minutes, _cooldown_minutes: form.cooldown_minutes, _max_participants: form.max_participants, _max_simultaneous_calls: form.max_simultaneous_calls });
    setSaving(false);
    if (error || !saved) return void toast.error(error?.message?.startsWith("Call length") ? error.message : "Couldn't save. Only the Owner can change calling limits.");
    toast.success("Calling settings saved. Calls already under way keep the limits they started with.");
    setForm(saved as Settings); void load();
  }
  async function restrict() {
    const name = who.trim().replace(/^@/, "");
    const { data: found } = await db.rpc("search_users", { _query: name, _limit: 5 });
    const match = ((found ?? []) as { id: string; username: string }[]).find(p => p.username?.toLowerCase() === name.toLowerCase());
    if (!match) return void toast.error("No member with that exact username was found.");
    const { error } = await db.rpc("staff_restrict_private_calls", { _user: match.id, _hours: hours.trim() ? Number(hours) : null, _reason: reason });
    if (error) return void toast.error(error.message || "Couldn't restrict calling for that member.");
    toast.success(`Calling restricted for @${match.username}`); setWho(""); setReason(""); void load();
  }
  async function act(fn: string, id: number, done: string) {
    const { error } = await db.rpc(fn, { _id: id });
    if (error) toast.error("That could not be saved."); else { toast.success(done); void load(); }
  }

  if (denied) return <AppShell><p className="p-6 text-sm">Owner and Admins only.</p></AppShell>;
  if (!data || !form) return <AppShell><p className="p-6 text-sm text-muted-foreground">Loading…</p></AppShell>;
  const gb = data.estimated_megabytes / 1024;
  const cost = Math.max(0, gb - FREE_GB) * DOLLARS_PER_GB;
  const stat = (label: string, value: string | number, help?: string) => <div className="rounded-lg border border-border p-3"><p className="text-xs font-semibold text-muted-foreground">{label}</p><p className="text-xl font-bold tabular-nums" data-stat={label}>{value}</p>{help && <p className="text-[11px] text-muted-foreground">{help}</p>}</div>;
  const toggle = (key: "calling_enabled" | "allow_video" | "allow_group" | "require_verified") => <label key={key} className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border px-3 text-sm font-semibold">{LABELS[key]}
    <input type="checkbox" className="size-5" checked={form[key]} disabled={!data.is_owner} onChange={e => setForm({ ...form, [key]: e.target.checked })} /></label>;
  const num = (key: "max_minutes" | "cooldown_minutes" | "max_participants" | "max_simultaneous_calls", min: number, max: number) => <label key={key} className="text-xs font-semibold">{LABELS[key]}
    <input type="number" min={min} max={max} value={form[key]} disabled={!data.is_owner} onChange={e => setForm({ ...form, [key]: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm" /></label>;

  return <AppShell>
    <div className="mx-auto max-w-3xl space-y-4 p-4" data-testid="communication-management">
      <Link to="/admin" className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground"><ArrowLeft className="h-3 w-3" /> Admin</Link>
      <div className="pb-hero p-4 sm:p-5"><PageTitle icon={PhoneCall} tone="highlight" title={<>Communication Management</>} subtitle={<>Private calling in Chat: usage, limits, reports and restrictions. Calls are never recorded, and nobody — including the Owner and Admins — can listen to or watch one.</>} /></div>

      <Card className="space-y-3 p-4">
        <p className="text-sm font-bold">Right now</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{stat("Active calls", data.active_calls)}{stat("People connected", data.connected_people)}{stat("Failed connections", data.failed_connections, "last 30 days")}{stat("Technical errors", data.technical_errors, "last 30 days")}</div>
        <p className="text-sm font-bold">Last 30 days</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stat("Voice calls", data.voice_calls)}{stat("Video calls", data.video_calls)}{stat("Group calls", data.group_calls)}{stat("Connected", data.connected_calls)}
          {stat("Not answered", data.unanswered_calls)}{stat("Average length", data.connected_calls ? clock(data.average_seconds) : "—")}
          {stat("Data used (estimate)", `${gb < 0.1 ? gb.toFixed(3) : gb.toFixed(1)} GB`, `of ${FREE_GB.toLocaleString()} GB included each month`)}
          {stat("Estimated cost", `$${cost.toFixed(2)}`, `$${DOLLARS_PER_GB.toFixed(2)} per GB above the included amount`)}
        </div>
        <p className="text-[11px] text-muted-foreground">Data and cost are estimates worked out from call minutes (about 0.3 MB a minute for each person's sound and 7.8 MB a minute for each person's picture). The calling provider's own bill is the exact figure.</p>
      </Card>

      {/* Owner-only: moved here from the Messages page so Messages holds conversations only. */}
      {data.is_owner && <div data-testid="owner-group-limit"><GroupSizeLimit /></div>}

      <Card className="space-y-3 p-4">
        <p className="text-sm font-bold">Calling limits {data.is_owner ? "" : "(only the Owner can change these)"}</p>
        <div className="grid gap-2 sm:grid-cols-2">{(["calling_enabled", "allow_video", "allow_group", "require_verified"] as const).map(toggle)}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{num("max_minutes", 1, 60)}{num("cooldown_minutes", 0, 1440)}{num("max_participants", 2, 8)}{num("max_simultaneous_calls", 1, 500)}</div>
        <p className="text-[11px] text-muted-foreground">Emergency use: switch off "Calling available" to stop all new calls at once, or switch off video or group calls only. Incoming calls ring for 45 seconds.</p>
        {data.is_owner && <Button className="min-h-11" disabled={saving} onClick={() => void save()} data-testid="save-call-settings">{saving ? "Saving…" : "Save calling limits"}</Button>}
      </Card>

      <Card className="space-y-3 p-4">
        <p className="text-sm font-bold">Reported calling abuse</p>
        {!data.open_reports.length && <p className="text-sm text-muted-foreground">No open reports.</p>}
        <PagedRecords rows={data.open_reports} as="div" label="reports">{(page) => page.map(r => <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-border p-3 text-sm">
          <div className="min-w-0"><p className="font-semibold">@{r.reporter ?? "member"} reported @{r.reported ?? "member"}</p><p className="[overflow-wrap:anywhere]">{r.reason}</p><p className="text-[11px] text-muted-foreground">{new Date(r.created_at).toLocaleString()}</p></div>
          <Button size="sm" variant="outline" className="min-h-10" onClick={() => void act("staff_review_private_call_report", r.id, "Marked as reviewed")}>Mark reviewed</Button>
        </div>)}</PagedRecords>
      </Card>

      <Card className="space-y-3 p-4">
        <p className="text-sm font-bold">Calling restrictions</p>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <label className="text-xs font-semibold">Username<input value={who} onChange={e => setWho(e.target.value)} placeholder="@username" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm" /></label>
          <label className="text-xs font-semibold">Hours (empty = until lifted)<input value={hours} onChange={e => setHours(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm" /></label>
          <label className="text-xs font-semibold sm:col-span-2">Reason (kept on file)<input value={reason} onChange={e => setReason(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm" /></label>
        </div>
        <Button variant="outline" className="min-h-11" disabled={who.trim().length < 2 || reason.trim().length < 3} onClick={() => void restrict()}>Restrict calling for this member</Button>
        <PagedRecords rows={data.restrictions} as="div" label="restrictions">{(page) => page.map(r => <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-border p-3 text-sm">
          <div className="min-w-0"><p className="font-semibold">@{r.username ?? "member"}</p><p className="[overflow-wrap:anywhere]">{r.reason}</p><p className="text-[11px] text-muted-foreground">{r.until ? `Until ${new Date(r.until).toLocaleString()}` : "Until lifted"}</p></div>
          <Button size="sm" variant="outline" className="min-h-10" onClick={() => void act("staff_lift_private_call_restriction", r.id, "Restriction lifted")}>Lift</Button>
        </div>)}</PagedRecords>
        {!data.restrictions.length && <p className="text-sm text-muted-foreground">No member's calling is restricted.</p>}
      </Card>

      {data.is_owner && <Card className="space-y-2 p-4">
        <p className="text-sm font-bold">Permanent record of limit changes</p>
        {!data.changes.length && <p className="text-sm text-muted-foreground">No changes yet. The approved limits are in use: 10 minutes, 4-hour cooldown, 8 people.</p>}
        <PagedRecords rows={data.changes} as="div" label="changes">{(page) => page.map(c => <div key={c.id} className="rounded-lg border border-border p-3 text-sm">
          <p className="font-semibold">@{c.by ?? "owner"} · {new Date(c.changed_at).toLocaleString()}</p>
          <p className="text-xs text-muted-foreground">{Object.keys(LABELS).filter(k => c.before[k] !== c.after[k]).map(k => `${LABELS[k]}: ${String(c.before[k])} → ${String(c.after[k])}`).join(" · ")}</p>
        </div>)}</PagedRecords>
      </Card>}
    </div>
  </AppShell>;
}
