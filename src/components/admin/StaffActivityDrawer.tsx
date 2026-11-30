import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Flag, MessageSquare, Gavel, Ban, FileText } from "lucide-react";

type Item = { kind: string; at: string; title: string; detail?: string | null; refId?: string | null; table: string };

export function formatAssigned(at: string | null | undefined): string {
  if (!at) return "Assignment date not recorded";
  const d = new Date(at);
  const days = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  return `Assigned ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} — ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}`;
}

export function StaffActivityDrawer({ staff, onOpenChange }: {
  staff: { user_id: string; username?: string; role: string; created_at?: string | null } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [flagging, setFlagging] = useState<Item | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!staff) return;
    setItems(null); setFailed(false);
    const id = staff.user_id;
    (async () => {
      const [dRes, msgRes, mrRes, urRes, sRes, aRes] = await Promise.all([
        supabase.from("disputes").select("id, reason, status, resolution_note, initial_decision_note, resolved_at, initial_decision_at, closed_at, created_at, resolved_by, initial_decision_by, closed_by")
          .or(`resolved_by.eq.${id},initial_decision_by.eq.${id},closed_by.eq.${id}`).order("created_at", { ascending: false }).limit(50),
        supabase.from("disputes").select("id, reason, messages").contains("messages", JSON.stringify([{ user_id: id }])).limit(50),
        supabase.from("moderation_reports").select("id, category, status, resolution_notes, resolved_at, updated_at").or(`resolved_by.eq.${id},assigned_admin_id.eq.${id}`).order("updated_at", { ascending: false }).limit(50),
        supabase.from("user_reports").select("id, category, target_label, status, resolution_note, resolved_at").eq("resolved_by", id).order("resolved_at", { ascending: false }).limit(50),
        supabase.from("user_suspensions").select("id, username, type, reason, expires_at, active, created_at").eq("by_admin_id", id).order("created_at", { ascending: false }).limit(50),
        supabase.from("admin_action_log").select("id, action, target_table, reason, created_at").eq("admin_id", id).order("created_at", { ascending: false }).limit(50),
      ]);
      if ([dRes, msgRes, mrRes, urRes, sRes, aRes].some((r) => r.error)) setFailed(true);
      const out: Item[] = [];
      for (const d of (dRes.data ?? []) as any[]) out.push({ kind: "Dispute handled", table: "disputes", refId: d.id, at: d.closed_at ?? d.resolved_at ?? d.initial_decision_at ?? d.created_at, title: `${d.reason ?? "Dispute"} · ${d.status}`, detail: d.resolution_note ?? d.initial_decision_note });
      for (const d of (msgRes.data ?? []) as any[]) for (const m of (d.messages ?? []) as any[]) if (m?.user_id === id) out.push({ kind: "Conversation", table: "disputes", refId: d.id, at: m.at, title: `Message in dispute: ${d.reason ?? ""}`, detail: m.body });
      for (const r of (mrRes.data ?? []) as any[]) out.push({ kind: "Report handled", table: "moderation_reports", refId: r.id, at: r.resolved_at ?? r.updated_at, title: `${r.category} · ${r.status}`, detail: r.resolution_notes });
      for (const r of (urRes.data ?? []) as any[]) out.push({ kind: "Report handled", table: "user_reports", refId: r.id, at: r.resolved_at, title: `${r.category ?? "Report"}${r.target_label ? ` · ${r.target_label}` : ""} · ${r.status}`, detail: r.resolution_note });
      for (const s of (sRes.data ?? []) as any[]) out.push({ kind: s.type === "ban" ? "Ban issued" : "Suspension issued", table: "user_suspensions", refId: s.id, at: s.created_at, title: `@${s.username} · ${s.expires_at ? `until ${new Date(s.expires_at).toLocaleDateString()}` : "permanent"}${s.active ? "" : " · lifted"}`, detail: s.reason });
      for (const a of (aRes.data ?? []) as any[]) out.push({ kind: "Admin action", table: "admin_action_log", refId: a.id, at: a.created_at, title: `${a.action}${a.target_table ? ` · ${a.target_table}` : ""}`, detail: a.reason });
      out.sort((a, b) => +new Date(b.at ?? 0) - +new Date(a.at ?? 0));
      setItems(out);
    })();
  }, [staff]);

  async function sendFlag() {
    if (!user || !staff || !flagging || note.trim().length < 10) return toast.error("Explain the concern (10+ characters)");
    const { error } = await supabase.from("moderation_reports").insert({
      reporter_id: user.id, subject_user_id: staff.user_id, subject_type: "user", subject_ref_id: flagging.refId ?? null,
      category: "staff_conduct",
      description: `Staff conduct flag on ${flagging.kind} (${flagging.table}${flagging.refId ? ` ${flagging.refId}` : ""}): ${note.trim()}`,
    } as any);
    if (error) return toast.error(error.message);
    toast.success("Flag sent for owner review");
    setFlagging(null); setNote("");
  }

  const icon = (k: string) => k.startsWith("Dispute") ? Gavel : k === "Conversation" ? MessageSquare : k.includes("issued") ? Ban : k.startsWith("Report") ? Flag : FileText;

  return (
    <Sheet open={!!staff} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>@{staff?.username ?? staff?.user_id.slice(0, 8)} · <span className="capitalize">{staff?.role}</span></SheetTitle>
          <SheetDescription>{formatAssigned(staff?.created_at)}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-2">
          {failed && <p className="rounded-lg bg-destructive/15 p-2 text-[11px] text-destructive">Some activity couldn't be loaded, so this list may be incomplete.</p>}
          {items === null && <p className="py-8 text-center text-xs text-muted-foreground">Loading activity…</p>}
          {items?.length === 0 && !failed && <p className="py-8 text-center text-xs text-muted-foreground">No recorded activity yet.</p>}
          {items?.map((it, i) => { const I = icon(it.kind); return (
            <div key={i} className="rounded-xl bg-card p-3 ring-1 ring-border">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><I className="h-3 w-3 shrink-0" />{it.kind} · {it.at ? new Date(it.at).toLocaleString() : "—"}</p>
                  <p className="mt-0.5 break-words text-xs font-bold">{it.title}</p>
                  {it.detail && <p className="mt-1 whitespace-pre-wrap break-words text-[11px] text-muted-foreground">{it.detail}</p>}
                </div>
                {staff?.user_id !== user?.id && (
                  <button onClick={() => { setFlagging(it); setNote(""); }} className="shrink-0 rounded-lg bg-destructive/15 px-2 py-1 text-[10px] font-bold text-destructive">Flag</button>
                )}
              </div>
              {flagging === it && (
                <div className="mt-2 space-y-1.5">
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What was wrong with how this was handled?"
                    className="w-full rounded-lg bg-input p-2 text-xs outline-hidden" />
                  <div className="flex gap-1.5">
                    <button onClick={sendFlag} className="rounded-lg bg-destructive px-3 py-1 text-[11px] font-bold text-destructive-foreground">Send to owner</button>
                    <button onClick={() => setFlagging(null)} className="rounded-lg bg-muted px-3 py-1 text-[11px] font-bold">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          ); })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
