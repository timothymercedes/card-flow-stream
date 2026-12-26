import { MemberAttention } from "@/components/MemberAttention";
import { announceEventFn } from "@/lib/eventEmail.functions";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { PageTitle } from "@/components/PageKit";
import { ShieldAlert as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ShieldAlert, Plus, ChevronDown, ChevronUp } from "lucide-react";
import { DisputeThread } from "@/components/DisputeThread";
import { DisputeAppeals } from "@/components/DisputeAppeals";
import { PARTICIPANT_DISPUTE_LIST_PROJECTION } from "@/lib/disputeWorkflow";

export const Route = createFileRoute("/disputes")({
  head: () => ({ meta: [{ title: "Disputes — PullBid Live" }, { name: "description", content: "Review your order disputes, responses, decisions and appeals." }, { property: "og:title", content: "Disputes — PullBid Live" }, { property: "og:description", content: "Your private order dispute center." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Disputes,
});

const REASONS = [
  { v: "not_received", l: "Item not received" },
  { v: "not_as_described", l: "Item not as described" },
  { v: "fake", l: "Counterfeit / fake" },
  { v: "fraud", l: "Fraud / scam" },
  { v: "other", l: "Other" },
];

function Disputes() {
  useTxLanguage();
  const { user, profile } = useAuth();
  const [list, setList] = useState<any[]>([]);
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => { const focus = window.location.hash.slice(1); if (list.some(d => d.id === focus)) { setExpanded(p => ({...p,[focus]:true})); document.getElementById(focus)?.scrollIntoView({block:'center'}); } }, [list]);
  const [form, setForm] = useState({ order_id: "", reason: "not_received", description: "" });

  async function load() {
    if (!user) return;
    const { data } = await supabase.from("disputes").select(PARTICIPANT_DISPUTE_LIST_PROJECTION)
      .or(`reporter_id.eq.${user.id},reported_user_id.eq.${user.id}`)
      .order("created_at", { ascending: false });
    setList(data || []);
  }
  useEffect(() => { load(); }, [user]);

  async function file() {
    if (!user || !profile) return;
    if (!form.description || form.description.length < 10) return toast.error(tx("Describe the issue in detail (10+ chars)"));
    let reportedUserId: string | null = null;
    if (form.order_id) {
      const { data: o } = await supabase.from("orders").select("seller_id").eq("id", form.order_id).maybeSingle();
      reportedUserId = o?.seller_id || null;
    }
    const { data: filed, error } = await supabase.from("disputes").insert({
      reporter_id: user.id,
      reporter_username: profile.username,
      reported_user_id: reportedUserId,
      order_id: form.order_id || null,
      reason: form.reason,
      description: form.description,
      status: "open",
    }).select("id").single();
    if (error) return toast.error(memberErrorText(error));
    if (filed?.id) void announceEventFn({ data: { event: "dispute_opened", disputeId: filed.id } }).catch(() => {});
    toast.success(tx("Dispute filed — admins will review"));
    setCreating(false);
    setForm({ order_id: "", reason: "not_received", description: "" });
    load();
  }

  if (!user) return (
    <AppShell><div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
      <p className="text-sm text-muted-foreground">{tx("Sign in to view disputes.")}</p>
      <Link to="/auth" search={{ returnTo: "/disputes" }} className="mt-4 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">{tx("Sign In")}</Link>
    </div></AppShell>
  );

  return (
    <AppShell>
      <div className="px-4 py-4 space-y-4">
        <MemberAttention only={["buyerDisputes", "sellerDisputes"]} className="" />
        <div className="pb-hero flex items-center justify-between gap-3 p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="live" title={<>{tx("Disputes")}</>} />
          <button onClick={() => setCreating((v) => !v)} className="flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
            <Plus className="h-3.5 w-3.5" /> {tx("File")}
          </button>
        </div>

        {creating && (
          <div className="pb-panel p-4 space-y-2">
            <p className="text-sm font-bold">{tx("New dispute")}</p>
            <input value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })} placeholder={tx("Order ID (optional)")} className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none" />
            <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none">
              {REASONS.map((r) => <option key={r.v} value={r.v}>{tx(r.l)}</option>)}
            </select>
            <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={tx("Describe what happened, with dates & details")} rows={4} className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none" />
            <button onClick={file} className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground">{tx("Submit Dispute")}</button>
            <p className="text-[10px] text-muted-foreground">{tx("Filing a fraudulent dispute or chargeback abuse may result in account suspension.")}</p>
          </div>
        )}

        {list.length === 0 && <div className="rounded-xl bg-card p-8 text-center text-sm text-muted-foreground">{tx("No disputes filed.")}</div>}

        <div className="space-y-2">
          {list.map((d) => {
            const open = !!expanded[d.id];
            return (
              <div id={d.id} key={d.id} className="pb-panel p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold">{tx(REASONS.find((r) => r.v === d.reason)?.l || "Other")}</p>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    d.status === "open" ? "bg-yellow-500/20 text-yellow-600" :
                    d.status === "investigating" ? "bg-blue-500/20 text-blue-500" :
                    d.status === "resolved" ? "bg-primary/20 text-primary" :
                    "bg-destructive/20 text-destructive"
                  }`}>{tx(({ open: "Open dispute", investigating: "Under review", resolved: "Resolved", closed: "Closed", dismissed: "Dismissed" } as Record<string, string>)[d.status] ?? "Under review")}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{d.description}</p>
                {d.resolution_note && <p className="mt-1 rounded bg-muted/50 p-2 text-[11px]"><strong>{tx("Resolution:")}</strong> {d.resolution_note}</p>}
                <div className="mt-1 flex items-center justify-between">
                  <p className="text-[10px] text-muted-foreground">{new Date(d.created_at).toLocaleString()}</p>
                  <button
                    onClick={() => setExpanded((x) => ({ ...x, [d.id]: !open }))}
                    className="flex items-center gap-1 text-[10px] font-semibold text-primary"
                  >
                    {open ? <>{tx("Hide messages")} <ChevronUp className="h-3 w-3" /></> : <>{tx("Open thread")} <ChevronDown className="h-3 w-3" /></>}
                  </button>
                </div>
                <DisputeAppeals disputeId={d.id} closed={d.status === "closed" || d.status === "dismissed"} />
                {open && <DisputeThread disputeId={d.id} />}
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
