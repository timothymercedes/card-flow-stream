import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { listMessageEvidence, type EvidenceRow } from "@/lib/messageEvidence.functions";

export const Route = createFileRoute("/admin/message-evidence")({
  head: () => ({ meta: [{ title: "Message evidence — Admin" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

const EVENT_LABEL: Record<string, string> = {
  edited: "Edited (text before the edit)", unsent: "Unsent by the author", removed: "Removed by host or moderator",
  reported: "Reported", pinned: "Pinned", unpinned: "Unpinned",
};

function Page() {
  const { user, loading: authLoading } = useAuth();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [username, setUsername] = useState("");
  const [reason, setReason] = useState("");
  const [scope, setScope] = useState<"all" | "dm" | "live">("all");
  const [rows, setRows] = useState<EvidenceRow[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fetchEvidence = useServerFn(listMessageEvidence);

  useEffect(() => {
    if (authLoading || !user) return;
    supabase.from("user_roles").select("role").eq("user_id", user.id).then(({ data }) => {
      const roles = ((data ?? []) as { role: string }[]).map((r) => r.role);
      setAllowed(roles.includes("admin") || roles.includes("owner"));
    });
  }, [user, authLoading]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 10) return toast.error("Write the reason for this review (at least 10 characters)");
    setBusy(true); setNote(null);
    try {
      const res = await fetchEvidence({ data: { username, reason, scope } });
      setRows(res.rows);
      if (!res.profile) setNote("No account with that username.");
      else if (!res.ready) setNote("Evidence storage is not active yet. It turns on with the pending database update.");
      else if (!res.rows.length) setNote(`No edited, unsent, removed or reported messages on record for @${res.profile.username}.`);
    } catch (err) {
      setRows(null); toast.error(err instanceof Error && err.message !== "forbidden" ? err.message : "You don't have access to this review.");
    } finally { setBusy(false); }
  }

  if (!user || allowed === false) return <AppShell><p className="p-8 text-center text-sm text-muted-foreground">Owner and admins only.</p></AppShell>;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <Link to="/admin" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Admin</Link>
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold"><ShieldAlert className="h-5 w-5 text-primary" /> Message evidence</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Original text of edited, unsent, removed and reported messages, kept for safety and dispute reviews. Members never see this.
            Every search is recorded with your name and reason, and the owner can read that record.
          </p>
        </div>
        <form onSubmit={search} className="space-y-2 pb-panel p-3">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" required className="min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
            <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} aria-label="Where" className="rounded-lg bg-input px-3 py-2 text-sm">
              <option value="all">Messages and live chat</option><option value="dm">Private messages</option><option value="live">Live chat</option>
            </select>
          </div>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for this review (report, dispute or safety case)" aria-label="Reason for this review" rows={2} required className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
          <button disabled={busy || allowed !== true} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy ? "Recording your reason…" : "Submit Reason & Grant Access"}</button>
        </form>
        {note && <p className="pb-panel p-4 text-sm text-muted-foreground">{note}</p>}
        <ul className="space-y-2">
          <PagedRecords rows={(rows ?? [])} as="li" label="records">{(page) => page.map((r) => (
            <li key={r.id} className="pb-panel p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                <span className="rounded bg-muted px-1.5 py-0.5 font-bold uppercase text-foreground">{r.scope === "dm" ? "Private" : "Live chat"}</span>
                <span className="font-semibold text-foreground">{EVENT_LABEL[r.event] ?? r.event}</span>
                <span>{new Date(r.created_at).toLocaleString()}</span>
                {r.legal_hold && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-600">On hold</span>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Author @{r.author ?? "unknown"}{r.counterpart ? ` · with @${r.counterpart}` : ""}{r.actor && r.event !== "reported" ? ` · by @${r.actor}` : ""}
                {r.event === "reported" && r.actor ? ` · reporter @${r.actor}` : ""}
              </p>
              {r.prev_content ? <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-2 text-sm">{r.prev_content}</p> : null}
              {r.has_attachment && <p className="mt-1 text-xs text-muted-foreground">An attachment was part of this message and is retained.</p>}
              {r.reason && <p className="mt-1 text-xs"><span className="text-muted-foreground">Reason or category:</span> {r.reason}</p>}
              <p className="mt-1 text-[10px] text-muted-foreground">Kept until {new Date(r.retain_until).toLocaleDateString()}</p>
            </li>
          ))}</PagedRecords>
        </ul>
      </div>
    </AppShell>
  );
}
