/**
 * LiveSellerDashboard — rebuilt for full real-time + clickable workflows.
 *
 * Tabs:
 *  - Watchers  → live presence (useStreamPresence). Click → moderation menu.
 *  - Buyers    → distinct paid buyers in this stream. Click → BuyerOrderPopover.
 *  - Pending   → orders awaiting_payment/processing/failed. Realtime flips ✅ on fix.
 *  - Winners   → recent paid orders. Click → BuyerOrderPopover.
 *  - Mods      → stream_moderators with add/remove.
 *  - Activity  → unified feed of orders, tips, promo, mod actions, joins.
 *
 * Top stats strip: Gross, Orders, Show time, Tips+Promo, Shares, Bookmarks, Watchers.
 * Everything subscribes to `dash-${streamId}` so the badges flip in real time.
 */
import { useCollabInvite } from "@/hooks/useCollabInvite";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { moderatorGrantRow, promotionProblem } from "@/lib/liveModerators";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  DollarSign, ShoppingBag, Clock, Gift, Share2, Bookmark, X, Minimize2, Maximize2,
  Users, Activity, Shield, Trophy, CreditCard, UserPlus,
  Trash2, VolumeX, Ban, Clock4, UserX, ChevronLeft, ChevronRight,
} from "lucide-react";
import { BuyerOrderPopover } from "@/components/BuyerOrderPopover";
import { useStreamPresence, type PresenceUser } from "@/hooks/useStreamPresence";
import { liveActionDone, liveActionRow, removedMembers, type LiveAction, type LiveActionRow } from "@/lib/liveRemoval";
import { ringLiveDoorbell } from "@/lib/liveDoorbell";
import { recordLiveAction } from "@/lib/liveModeration";
import { toast } from "sonner";
import { UserAvatar } from "@/components/UserAvatar";
import { FreeLiveShowBoost } from "@/components/FreeLiveShowBoost";
import type { ActivityNotice } from "@/lib/liveActivity";

type Stats = {
  grossSales: number;
  orderCount: number;
  tipsAndPromo: number;
  pendingPayments: number;
  bookmarks: number;
};

type ActivityRow = {
  id: string;
  kind: "order" | "tip" | "promo" | "mod" | "join";
  text: string;
  amount?: number;
  at: string;
};

type OrderRow = {
  id: string;
  buyer_id: string;
  buyer_username: string;
  title: string;
  amount: number;
  payment_status: string;
  created_at: string;
};

type ModRow = { mod_user_id: string; mod_username: string };
type Tab = "stats" | "watchers" | "buyers" | "pending" | "winners" | "mods" | "activity";

function fmtMoney(n: number) {
  const v = Number(n) || 0;
  if (v >= 10000) return `$${(v / 1000).toFixed(1)}k`;
  if (v >= 1000) return `$${(v / 1000).toFixed(2)}k`;
  // Show cents for non-zero small amounts so $1.23 doesn't render as "$1"
  return v > 0 && v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v)}`;
}
function fmtElapsed(ms: number) {
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}


async function applyMod(streamId: string, actorId: string | null | undefined, target: { id: string; username: string }, action: LiveAction, durationSec = 0): Promise<boolean> {
  const result = await recordLiveAction(streamId, actorId, target, action, durationSec);
  if (!result.ok) { toast.error(result.problem); return false; }
  toast.success(liveActionDone(action, target.username, durationSec));
  return true;
}

export function LiveSellerDashboard({
  streamId, hostId, startedAt, viewerCount, scheduledShowId, isFlex = false,
  fill, startHidden, compact = false, activityNotices = [], viewers: roomViewers,
  currentUserId, currentUsername, currentAvatarUrl,
}: {
  streamId: string;
  hostId: string;
  startedAt: string | null;
  viewerCount: number;
  scheduledShowId?: string | null;
  isFlex?: boolean;
  currentUserId?: string | null;
  currentUsername?: string | null;
  currentAvatarUrl?: string | null;
  /** The live room's own watcher list. Given, the dashboard shows it instead of keeping a second, competing one. */
  viewers?: readonly PresenceUser[];
  /** Fill the seller-tools column instead of floating at a fixed width. */
  fill?: boolean;
  /** Move existing statistics into the same tab area on stacked or short screens. */
  compact?: boolean;
  /** Existing privacy-checked room notices, not a second presence subscription. */
  activityNotices?: readonly ActivityNotice[];
  /** Start folded to its tab (phones and upright tablets), so it never covers the video. */
  startHidden?: boolean;
}) {
  const sendInvite = useCollabInvite(streamId, hostId, currentUsername || "host");
  const [collapsed, setCollapsed] = useState(false);
  const [hidden, setHidden] = useState(false);
  // On a phone the open dashboard covered the bid and the auction controls, so it starts as a small tab on the
  // edge of the screen; one tap opens it and the X folds it away again.
  useEffect(() => { if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) setHidden(true); }, []);
  const foldedOnce = useRef(false);
  useEffect(() => { if (startHidden && !foldedOnce.current) { foldedOnce.current = true; setHidden(true); } }, [startHidden]);
  const [tab, setTab] = useState<Tab>("watchers");
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabEdges, setTabEdges] = useState({ left: false, right: false });
  const updateTabEdges = () => {
    const el = tabsRef.current;
    if (el) setTabEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  };
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateTabEdges);
    observer.observe(el);
    updateTabEdges();
    return () => observer.disconnect();
  }, [hidden, collapsed, compact]);
  useEffect(() => {
    tabsRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    updateTabEdges();
  }, [tab, hidden, collapsed, compact]);
  const scrollTabs = (direction: number) => {
    const el = tabsRef.current;
    if (el) el.scrollBy({ left: direction * Math.max(100, el.clientWidth * 0.75), behavior: "auto" });
  };
  const [stats, setStats] = useState<Stats>({ grossSales: 0, orderCount: 0, tipsAndPromo: 0, pendingPayments: 0, bookmarks: 0 });
  const [shareCount, setShareCount] = useState(0);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [mods, setMods] = useState<ModRow[]>([]);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [openUser, setOpenUser] = useState<{ id: string; username: string } | null>(null);
  const [openStat, setOpenStat] = useState<null | "gross" | "time" | "tips" | "shares" | "saves">(null);
  const [addModSearch, setAddModSearch] = useState("");
  const [, setTick] = useState(0);

  // Read-only here: the live room is the one place that reports this account as watching.
  const ownList = useStreamPresence(roomViewers ? null : streamId, null, null, null);
  const [actions, setActions] = useState<LiveActionRow[]>([]);
  const removed = useMemo(() => removedMembers(actions), [actions]);
  const removedIds = useMemo(() => new Set(removed.map((m) => m.id)), [removed]);
  const viewers = useMemo(() => (roomViewers ?? ownList.viewers).filter((v) => !removedIds.has(v.user_id)), [roomViewers, ownList.viewers, removedIds]);
  // Moderators removed during this show, so the host can put one back with one tap.
  const [formerMods, setFormerMods] = useState<ModRow[]>([]);
  void currentUsername; void currentAvatarUrl;

  useEffect(() => {
    const i = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(i);
  }, []);

  // Single load+subscribe for orders/tips/promo/mods/activity
  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      const [ordersRes, tipsRes, promoRes, shoutoutsRes, modsRes, mutesRes, bookmarksRes] = await Promise.all([
        supabase.from("orders").select("id, buyer_id, title, amount, payment_status, created_at").eq("stream_id", streamId).order("created_at", { ascending: false }),
        supabase.from("stream_tips").select("id, buyer_id, buyer_username, amount, status, created_at").eq("stream_id", streamId).order("created_at", { ascending: false }),
        supabase.from("stream_promotions").select("id, promoter_id, promoter_username, amount, status, created_at").eq("stream_id", streamId).order("created_at", { ascending: false }),
        supabase.from("stream_shoutouts").select("id, buyer_id, buyer_username, amount, message, created_at").eq("stream_id", streamId).order("created_at", { ascending: false }),
        supabase.from("stream_moderators").select("mod_user_id, mod_username").eq("stream_id", streamId),
        supabase.from("stream_chat_actions").select("target_user_id, target_username, action, expires_at, created_at").eq("stream_id", streamId).order("created_at", { ascending: false }).limit(300),
        scheduledShowId
          ? supabase.from("show_bookmarks" as any).select("id", { count: "exact", head: true }).eq("show_id", scheduledShowId)
          : Promise.resolve({ count: 0 } as any),
      ]);
      if (cancelled) return;

      const ordersData = ordersRes.data || [];
      // Count paid tips, plus pending/processing so buyers see their tip
      // reflected immediately (status flips to paid once the webhook lands).
      const tips = (tipsRes.data || []).filter((t: any) => t.status !== "failed" && t.status !== "refunded");
      const promos = (promoRes.data || []).filter((p: any) => p.status !== "failed" && p.status !== "refunded");
      const shoutouts = (shoutoutsRes.data || []);
      const paidOrders = ordersData.filter((o: any) => o.payment_status === "paid");
      const pendingOrders = ordersData.filter((o: any) => o.payment_status !== "paid");

      setStats({
        grossSales: paidOrders.reduce((s: number, o: any) => s + Number(o.amount || 0), 0),
        orderCount: ordersData.length,
        tipsAndPromo:
          tips.reduce((s: number, t: any) => s + Number(t.amount || 0), 0) +
          promos.reduce((s: number, p: any) => s + Number(p.amount || 0), 0) +
          shoutouts.reduce((s: number, x: any) => s + Number(x.amount || 0), 0),
        pendingPayments: pendingOrders.length,
        bookmarks: (bookmarksRes as any)?.count || 0,
      });

      // Enrich buyer usernames
      const buyerIds = Array.from(new Set(ordersData.map((o: any) => o.buyer_id).filter(Boolean)));
      const usernameMap = new Map<string, string>();
      if (buyerIds.length > 0) {
        const { data: profs } = await supabase.from("profiles").select("id, username").in("id", buyerIds);
        (profs || []).forEach((p: any) => usernameMap.set(p.id, p.username));
      }
      setOrders(
        ordersData.map((o: any) => ({
          id: o.id, buyer_id: o.buyer_id,
          buyer_username: usernameMap.get(o.buyer_id) || "buyer",
          title: o.title, amount: Number(o.amount || 0),
          payment_status: o.payment_status, created_at: o.created_at,
        })),
      );

      setMods((modsRes.data || []) as ModRow[]);
      setActions((mutesRes.data || []) as LiveActionRow[]);

      // Activity feed
      const acts: ActivityRow[] = [];
      paidOrders.slice(0, 15).forEach((o: any) => acts.push({
        id: `o-${o.id}`, kind: "order", text: `Order paid · ${o.title}`,
        amount: Number(o.amount), at: o.created_at,
      }));
      tips.slice(0, 10).forEach((t: any) => acts.push({
        id: `t-${t.id}`, kind: "tip", text: `Tip from @${t.buyer_username}`,
        amount: Number(t.amount), at: t.created_at,
      }));
      promos.slice(0, 10).forEach((p: any) => acts.push({
        id: `p-${p.id}`, kind: "promo", text: `Promo from @${p.promoter_username}`,
        amount: Number(p.amount), at: p.created_at,
      }));
      shoutouts.slice(0, 10).forEach((x: any) => acts.push({
        id: `s-${x.id}`, kind: "tip", text: `Shout-out from @${x.buyer_username || "viewer"}`,
        amount: Number(x.amount), at: x.created_at,
      }));
      (mutesRes.data || []).slice(0, 30).forEach((a: any) => acts.push({
        id: `m-${a.created_at}-${a.target_user_id}`, kind: "mod",
        text: `${a.action === "ban" ? "removed from this live" : a.action === "unban" ? "let back in" : a.action} · @${a.target_username || "user"}`, at: a.created_at,
      }));
      acts.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
      setActivity(acts.slice(0, 40));
    }
    loadAll();
    const ch = supabase
      .channel(`dash-${streamId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `stream_id=eq.${streamId}` }, loadAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "stream_tips", filter: `stream_id=eq.${streamId}` }, loadAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "stream_promotions", filter: `stream_id=eq.${streamId}` }, loadAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "stream_shoutouts", filter: `stream_id=eq.${streamId}` }, loadAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "stream_chat_actions", filter: `stream_id=eq.${streamId}` }, loadAll)
      .on("postgres_changes", { event: "*", schema: "public", table: "stream_moderators", filter: `stream_id=eq.${streamId}` }, loadAll)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [streamId, scheduledShowId]);

  // local share count
  useEffect(() => {
    const key = `pb-share-count-${streamId}`;
    setShareCount(Number(localStorage.getItem(key) || "0"));
    function onShare(e: Event) {
      const ce = e as CustomEvent<{ streamId: string }>;
      if (ce.detail?.streamId !== streamId) return;
      const n = Number(localStorage.getItem(key) || "0") + 1;
      localStorage.setItem(key, String(n));
      setShareCount(n);
    }
    window.addEventListener("pb:share", onShare as EventListener);
    return () => window.removeEventListener("pb:share", onShare as EventListener);
  }, [streamId]);

  const showTime = startedAt ? Date.now() - new Date(startedAt).getTime() : 0;
  const livePresenceCount = viewers.length || viewerCount || 0;

  const distinctBuyers = useMemo(() => {
    const m = new Map<string, { buyer_id: string; buyer_username: string; total: number; count: number }>();
    orders.filter((o) => o.payment_status === "paid").forEach((o) => {
      const cur = m.get(o.buyer_id);
      if (cur) { cur.total += o.amount; cur.count += 1; }
      else m.set(o.buyer_id, { buyer_id: o.buyer_id, buyer_username: o.buyer_username, total: o.amount, count: 1 });
    });
    return Array.from(m.values());
  }, [orders]);

  const pendingOrders = useMemo(
    () => orders.filter((o) => ["awaiting_payment", "processing", "failed"].includes(o.payment_status)),
    [orders],
  );
  const winners = useMemo(
    () => orders.filter((o) => o.payment_status === "paid").slice(0, 30),
    [orders],
  );

  async function promote(target: { id: string; username: string }): Promise<boolean> {
    const { error } = await supabase.from("stream_moderators").insert(moderatorGrantRow(streamId, hostId, target) as any);
    if (error) { toast.error(promotionProblem(error) ?? "The promotion could not be saved."); return false; }
    setMods((list) => list.some((m) => m.mod_user_id === target.id) ? list : [...list, { mod_user_id: target.id, mod_username: target.username }]);
    setFormerMods((list) => list.filter((m) => m.mod_user_id !== target.id));
    ringLiveDoorbell(streamId, "team");
    toast.success(`@${target.username} promoted to mod`);
    return true;
  }

  async function addModerator() {
    const q = addModSearch.trim().replace(/^@/, "");
    if (!q) return;
    // The public identity lookup: a host cannot read another member's account record, so the old lookup found nobody.
    const { data: found } = await (supabase.rpc as any)("public_profile_by_username", { _username: q });
    const prof = (Array.isArray(found) ? found[0] : found) as { id: string; username: string } | null | undefined;
    if (!prof) { toast.error(`No user @${q}`); return; }
    if (await promote({ id: prof.id, username: prof.username })) setAddModSearch("");
  }

  async function removeModerator(modUserId: string, username: string): Promise<boolean> {
    const { error } = await supabase.from("stream_moderators").delete()
      .eq("stream_id", streamId).eq("mod_user_id", modUserId);
    if (error) { toast.error("The moderator could not be removed. Please try again."); return false; }
    setMods((list) => list.filter((m) => m.mod_user_id !== modUserId));
    setFormerMods((list) => [{ mod_user_id: modUserId, mod_username: username }, ...list.filter((m) => m.mod_user_id !== modUserId)]);
    // Tells every device in the room to re-read the team now: the badge, tools and Private Team Chat go at once.
    ringLiveDoorbell(streamId, "team");
    toast.success(`@${username} removed as mod`);
    return true;
  }

  /** Removing a member from this live also ends their moderator role, or the removal would not bind them. */
  async function act(target: { id: string; username: string }, action: LiveAction, durationSec = 0) {
    const wasMod = action === "ban" ? mods.find((m) => m.mod_user_id === target.id) : undefined;
    if (await applyMod(streamId, currentUserId, target, action, durationSec)) {
      if (wasMod) { setMods((list) => list.filter((m) => m.mod_user_id !== target.id)); setFormerMods((list) => [wasMod, ...list.filter((m) => m.mod_user_id !== target.id)]); }
      setActions((list) => [{ ...liveActionRow(streamId, currentUserId ?? "", target, action, durationSec), created_at: new Date().toISOString() }, ...list]);
    }
  }

  async function blockEverywhere(target: { id: string; username: string }) {
    if (!currentUserId || currentUserId !== hostId) return;
    const { error } = await supabase.from("user_blocks").insert({ blocker_id: currentUserId, blocked_id: target.id });
    if (error && error.code !== "23505") { toast.error(/staff|admin/i.test(error.message ?? "") ? "Staff members cannot be blocked." : "The block could not be saved. Please try again."); return; }
    ringLiveDoorbell(streamId, "removal");
    toast.success(`@${target.username} is blocked from all your shows. You can unblock them in your settings.`);
  }

  if (hidden) {
    return (
      <button
        onClick={() => setHidden(false)}
        className="pointer-events-auto flex items-center gap-1 rounded-l-lg bg-primary/90 px-2 py-2 text-[10px] font-bold text-primary-foreground shadow-lg backdrop-blur"
        title={isFlex ? "Open Flex Dashboard" : "Open Seller Dashboard"} aria-label={isFlex ? "Open Flex Dashboard" : "Open Seller Dashboard"}
        style={{ minHeight: 44, minWidth: 44 }}
      >
        📊 <span className="hidden md:inline">Dashboard</span>
      </button>
    );
  }

  const StatTile = ({ icon: Icon, label, value, accent, onClick }: { icon: any; label: string; value: string; accent?: string; onClick?: () => void }) => (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-0 flex-col rounded-lg bg-black/60 px-2 py-1.5 text-left ring-1 ring-white/10 backdrop-blur transition hover:bg-white/10 hover:ring-white/25 active:scale-[0.98] ${accent || ""}`}
      title={`View ${label} details`}
    >
      <div className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-white/60">
        <Icon className="h-2.5 w-2.5" /> {label}
      </div>
      <div className="truncate text-sm font-extrabold tabular-nums leading-tight text-white">{value}</div>
    </button>
  );

  const AudienceIdentity = ({ id, username, detail }: { id: string; username: string; detail?: string }) => {
    const person = viewers.find((v) => v.user_id === id);
    const role = id === hostId ? "Host" : mods.some((m) => m.mod_user_id === id) ? "Mod" : null;
    return <span className="flex min-w-0 flex-1 items-center gap-2">
      <span aria-hidden="true" className="shrink-0"><UserAvatar username={username} avatarUrl={person?.avatar_url} noLink size="sm" /></span>
      <span className="min-w-0 flex-1">
        <span className="block break-all text-xs font-bold leading-4">@{username}</span>
        {detail && <span className="block break-words text-[10px] leading-3 text-white/60">{detail}</span>}
        {role && <span className="mt-0.5 inline-block rounded-full bg-primary/30 px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">{role}</span>}
      </span>
    </span>;
  };

  const TabBtn = ({ id, icon: Icon, label, count }: { id: Tab; icon: any; label: string; count?: number }) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`flex shrink-0 items-center gap-1 rounded-t-md border-b-2 px-2 py-1.5 text-[11px] font-bold transition ${
        tab === id ? "border-primary bg-white/5 text-white" : "border-transparent text-white/55 hover:text-white"
      }`}
    >
      <Icon className="h-3 w-3" /> {label}
      {typeof count === "number" && count > 0 && (
        <span className="rounded-full bg-primary/30 px-1.5 text-[10px] tabular-nums text-white">{count}</span>
      )}
    </button>
  );

  const summary = <>
<div data-testid="dashboard-tiles" className={`grid shrink-0 gap-1 ${isFlex ? "grid-cols-3" : "grid-cols-4"}`}>
        {!isFlex && <StatTile icon={DollarSign} label="Gross" value={fmtMoney(stats.grossSales)} accent="ring-emerald-500/20" onClick={() => { setCollapsed(false); setOpenStat("gross"); }} />}
        {!isFlex && <StatTile icon={ShoppingBag} label="Orders" value={String(stats.orderCount)} onClick={() => { setCollapsed(false); setTab("buyers"); }} />}
        <StatTile icon={Users} label="Watching" value={String(livePresenceCount)} accent="ring-primary/20" onClick={() => { setCollapsed(false); setTab("watchers"); }} />
        <StatTile icon={Clock} label="Time" value={fmtElapsed(showTime)} onClick={() => setOpenStat("time")} />
        <StatTile icon={Gift} label="Tips" value={fmtMoney(stats.tipsAndPromo)} accent="ring-purple-500/20" onClick={() => setOpenStat("tips")} />
        <StatTile icon={Share2} label="Shares" value={String(shareCount)} onClick={() => setOpenStat("shares")} />
        <StatTile icon={Bookmark} label="Saves" value={String(stats.bookmarks)} onClick={() => setOpenStat("saves")} />
        {!isFlex && <StatTile icon={CreditCard} label="Pending" value={String(stats.pendingPayments)} accent={stats.pendingPayments > 0 ? "ring-rose-500/30" : ""} onClick={() => { setCollapsed(false); setTab("pending"); }} />}
      </div>

  </>;
  const boost = <div className="h-28 shrink-0 overflow-y-auto"><FreeLiveShowBoost streamId={streamId} /></div>;

  return (
    <div data-testid="audience-dashboard" className={`pointer-events-auto flex min-h-0 flex-col rounded-2xl bg-gradient-to-b from-black/90 via-black/75 to-black/90 p-2 ring-1 ring-white/15 shadow-[0_10px_36px_-6px_rgba(0,0,0,0.7)] backdrop-blur-xl ${fill ? "max-h-[inherit] w-full overflow-hidden" : "max-h-[inherit] w-72 max-w-[calc(100vw-16px)] overflow-hidden sm:w-80"}`}>
      <div className="mb-2 flex shrink-0 items-center justify-between">
        <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.15em] text-white">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-live opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-live" />
          </span>
          {isFlex ? "Flex Dashboard" : "Live Dashboard"}

        </p>
        <div className="flex items-center gap-1">
          <button onClick={() => setCollapsed((v) => !v)} type="button" aria-expanded={!collapsed} aria-controls="live-audience-list" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10" title={collapsed ? "Expand" : "Collapse"}>
            {collapsed ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button onClick={() => setHidden(true)} type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10" title="Hide">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>


      {/* The statistics panel stays in view on every screen; only the weekly boost moves into its own tab when space is short. */}
      {!collapsed && (!isFlex || !compact) && summary}
      {!collapsed && !compact && !isFlex && boost}

      {!collapsed && (
        <>
          <div className="mt-1.5 flex min-w-0 shrink-0 items-center border-b border-white/10">
          <button type="button" aria-label="Scroll dashboard tabs left" disabled={!tabEdges.left} onClick={() => scrollTabs(-1)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10 disabled:opacity-25"><ChevronLeft className="h-4 w-4" /></button>
          <div ref={tabsRef} onScroll={updateTabEdges} role="tablist" aria-label="Live Dashboard sections" className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        <TabBtn id="watchers" icon={Users} label={`Watchers`} count={livePresenceCount} />
            <TabBtn id="mods" icon={Shield} label="Mods" count={mods.length} />
            {!isFlex && <TabBtn id="buyers" icon={ShoppingBag} label="Buyers" count={distinctBuyers.length} />}
            {!isFlex && <TabBtn id="pending" icon={CreditCard} label="Pending" count={pendingOrders.length} />}
            {!isFlex && <TabBtn id="winners" icon={Trophy} label="Winners" count={winners.length} />}
            <TabBtn id="activity" icon={Activity} label="Activity" />
            {compact && <TabBtn id="stats" icon={Gift} label={isFlex ? "Stats" : "Boost"} />}
          </div>
          <button type="button" aria-label="Scroll dashboard tabs right" disabled={!tabEdges.right} onClick={() => scrollTabs(1)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10 disabled:opacity-25"><ChevronRight className="h-4 w-4" /></button>
          </div>

          <div id="live-audience-list" role="tabpanel" aria-label="Live audience list" data-testid="live-audience-list" className="mt-1 h-[280px] min-h-0 shrink overflow-y-auto overscroll-contain rounded-lg bg-black/40 p-1 ring-1 ring-white/5">
            {tab === "stats" && (isFlex ? summary : boost)}
            {tab === "watchers" && activityNotices.some((notice) => notice.kind === "leave") && (
              <div role="log" aria-label="Watcher departures" className="mb-2 border-b border-white/10 px-2 py-2">
                {activityNotices.filter((notice) => notice.kind === "leave").slice(-10).reverse().map((notice) => (
                  <p key={notice.id} className="break-words py-1 text-xs text-white/60">{notice.text.replace(/left the live\.$/, "left the chat.")}</p>
                ))}
              </div>
            )}
            {tab === "watchers" && (
              livePresenceCount === 0 ? (
                <p className="p-3 text-center text-[11px] text-white/50">No live viewers right now. Share your stream to bring people in.</p>
              ) : (
                viewers.map((v) => {
                  return (
                    <button
                      key={v.user_id}
                      onClick={() => setOpenUser({ id: v.user_id, username: v.username })}
                      className="flex min-h-14 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-white/90 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <AudienceIdentity id={v.user_id} username={v.username} />
                    </button>
                  );
                })
              )
            )}

            {tab === "watchers" && removed.length > 0 && (
              <div data-testid="removed-members" className="mt-2 border-t border-white/10 px-2 pt-2">
                <p className="pb-1 text-[11px] font-bold uppercase tracking-wider text-white/60">Removed from this live ({removed.length})</p>
                <p className="pb-1 text-[11px] text-white/50">Only for this show. They can join your next one.</p>
                {removed.map((m) => (
                  <div key={m.id} className="flex min-h-11 items-center justify-between gap-2 py-1 text-xs text-white/90">
                    <span className="min-w-0 break-all font-bold">@{m.username}</span>
                    <button type="button" onClick={() => act({ id: m.id, username: m.username }, "unban")} className="min-h-9 shrink-0 rounded-full bg-emerald-500/20 px-3 text-[11px] font-bold text-emerald-200 ring-1 ring-emerald-500/30 hover:bg-emerald-500/30">Let back in</button>
                  </div>
                ))}
              </div>
            )}

            {tab === "buyers" && (
              distinctBuyers.length === 0 ? (
                <p className="p-3 text-center text-[11px] text-white/50">No buyers yet. Start an auction!</p>
              ) : (
                distinctBuyers.map((b) => (
                  <button
                    key={b.buyer_id}
                    onClick={() => {
                      const firstOrder = orders.find((o) => o.buyer_id === b.buyer_id);
                      if (firstOrder) setOpenOrderId(firstOrder.id);
                    }}
                    className="flex min-h-14 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <AudienceIdentity id={b.buyer_id} username={b.buyer_username} />
                    <span className="shrink-0 text-white/60">{b.count} item{b.count === 1 ? "" : "s"}</span>
                    <span className="font-bold tabular-nums text-emerald-300">{fmtMoney(b.total)}</span>
                  </button>
                ))
              )
            )}

            {tab === "pending" && (
              pendingOrders.length === 0 ? (
                <p className="p-3 text-center text-[11px] text-white/50">No pending payments. All clear ✅</p>
              ) : (
                pendingOrders.map((o) => {
                  const cls = o.payment_status === "failed" ? "bg-rose-500/30 text-rose-200"
                    : o.payment_status === "processing" ? "bg-amber-500/30 text-amber-200"
                    : "bg-zinc-500/30 text-zinc-200";
                  const lbl = o.payment_status === "failed" ? "🔴 failed"
                    : o.payment_status === "processing" ? "🟡 proc" : "⏳ awaiting";
                  return (
                    <button
                      key={o.id}
                      onClick={() => setOpenOrderId(o.id)}
                      className="flex min-h-14 w-full flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <AudienceIdentity id={o.buyer_id} username={o.buyer_username} detail={o.title} />
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${cls}`}>{lbl}</span>
                      <span className="font-bold tabular-nums text-emerald-300">{fmtMoney(o.amount)}</span>
                    </button>
                  );
                })
              )
            )}

            {tab === "winners" && (
              winners.length === 0 ? (
                <p className="p-3 text-center text-[11px] text-white/50">No auction wins yet.</p>
              ) : (
                winners.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setOpenOrderId(o.id)}
                    className="flex min-h-14 w-full flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <AudienceIdentity id={o.buyer_id} username={o.buyer_username} detail={o.title} />
                    <span className="font-bold tabular-nums text-emerald-300">{fmtMoney(o.amount)}</span>
                  </button>
                ))
              )
            )}

            {tab === "mods" && (
              <>
                <div className="mb-1 flex gap-1">
                  <input
                    value={addModSearch}
                    onChange={(e) => setAddModSearch(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addModerator(); }}
                    placeholder="@username"
                    className="flex-1 rounded bg-white/5 px-1.5 py-1 text-[11px] text-white placeholder:text-white/30 outline-none ring-1 ring-white/10 focus:ring-primary"
                  />
                  <button onClick={addModerator} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground hover:bg-primary/90">
                    <UserPlus className="h-3 w-3" />
                  </button>
                </div>
                {mods.length === 0 ? (
                  <p className="p-2 text-center text-[11px] text-white/50">No mods yet. Add one above.</p>
                ) : (
                  mods.map((m) => (
                    <div key={m.mod_user_id} className="flex items-center justify-between rounded px-1.5 py-1 text-[11px] hover:bg-white/5">
                      <span className="font-bold text-white/90">@{m.mod_username}</span>
                      <button
                        onClick={() => removeModerator(m.mod_user_id, m.mod_username)}
                        className="flex h-11 w-11 items-center justify-center rounded text-white/60 hover:bg-rose-500/20 hover:text-rose-200"
                        title="Remove mod" aria-label={`Remove @${m.mod_username} as moderator`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
                {formerMods.length > 0 && (
                  <div data-testid="former-mods" className="mt-2 border-t border-white/10 pt-2">
                    <p className="px-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider text-white/60">Removed this show</p>
                    {formerMods.map((m) => (
                      <div key={m.mod_user_id} className="flex min-h-11 items-center justify-between gap-2 px-1.5 text-[11px] text-white/80">
                        <span className="min-w-0 break-all">@{m.mod_username}</span>
                        <button type="button" onClick={() => promote({ id: m.mod_user_id, username: m.mod_username })} className="min-h-9 shrink-0 rounded-full bg-blue-500/20 px-3 font-bold text-blue-200 ring-1 ring-blue-500/30 hover:bg-blue-500/30">Make mod again</button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {tab === "activity" && (
              activity.length === 0 ? (
                <p className="p-3 text-center text-[11px] text-white/50">No activity yet.</p>
              ) : (
                activity.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded px-1.5 py-1 text-[11px] text-white/90">
                    <span className="min-w-0 flex-1 truncate">
                      <span className={`mr-1 ${
                        a.kind === "tip" ? "text-purple-300"
                        : a.kind === "promo" ? "text-orange-300"
                        : a.kind === "mod" ? "text-rose-300"
                        : "text-emerald-300"
                      }`}>
                        {a.kind === "tip" ? "💝" : a.kind === "promo" ? "🔥" : a.kind === "mod" ? "🛡️" : "🛒"}
                      </span>
                      {a.text}
                    </span>
                    {typeof a.amount === "number" && (
                      <span className="ml-2 font-bold tabular-nums text-emerald-300">{fmtMoney(a.amount)}</span>
                    )}
                  </div>
                ))
              )
            )}


          </div>
        </>
      )}

      {openOrderId && <BuyerOrderPopover orderId={openOrderId} onClose={() => setOpenOrderId(null)} />}

      {openUser && (
        <Dialog open onOpenChange={(on) => { if (!on) setOpenUser(null); }}>
          <DialogContent aria-label="Watcher actions" aria-describedby={undefined} className="z-[210] flex max-h-[85dvh] max-w-xs flex-col gap-0 overflow-hidden rounded-2xl p-4">
            <button type="button" onClick={() => setOpenUser(null)} className="mb-2 flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2 text-sm font-bold hover:bg-muted"><ChevronLeft className="h-4 w-4" />Back to dashboard</button>
            <div className="mb-3 flex shrink-0 items-center justify-between">
              <DialogTitle className="text-sm font-extrabold">@{openUser.username}</DialogTitle>
            </div>
            <div className="min-h-0 space-y-1.5 overflow-y-auto overscroll-contain">
              {currentUserId === hostId && openUser.id !== hostId && !removedIds.has(openUser.id) && (
                <button type="button" disabled={sendInvite.isPending} onClick={async () => {
                  try { await sendInvite.mutateAsync(openUser); setOpenUser(null); }
                  catch { /* Keep the menu open when the invite is refused. */ }
                }} className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"><UserPlus className="h-4 w-4" />{sendInvite.isPending ? "Sending…" : "Collab"}</button>
              )}
              {removedIds.has(openUser.id) ? (
                <button onClick={() => { void act(openUser, "unban"); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25">
                  <UserX className="h-3.5 w-3.5" /> Let back into this live
                </button>
              ) : (<>
                <button onClick={() => { void act(openUser, "mute"); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 ring-1 ring-amber-500/30 hover:bg-amber-500/25">
                  <VolumeX className="h-3.5 w-3.5" /> Mute in chat
                </button>
                <button onClick={() => { void act(openUser, "timeout", 300); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-orange-500/15 px-3 py-2 text-xs font-bold text-orange-200 ring-1 ring-orange-500/30 hover:bg-orange-500/25">
                  <Clock4 className="h-3.5 w-3.5" /> Timeout 5 minutes
                </button>
                <button onClick={() => { void act(openUser, "unmute"); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25">
                  <UserX className="h-3.5 w-3.5" /> Unmute
                </button>
                <button data-testid="remove-from-live" onClick={() => { void act(openUser, "ban"); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-rose-500/15 px-3 py-2 text-left text-xs font-bold text-rose-200 ring-1 ring-rose-500/30 hover:bg-rose-500/25">
                  <Ban className="h-3.5 w-3.5 shrink-0" /> <span>Remove from this live<span className="block text-[10px] font-normal text-rose-200/70">This show only. You can let them back in.</span></span>
                </button>
              </>)}
              {currentUserId === hostId && (
                <button onClick={() => { void blockEverywhere(openUser); setOpenUser(null); }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg bg-red-700/20 px-3 py-2 text-left text-xs font-bold text-red-200 ring-1 ring-red-500/40 hover:bg-red-700/30">
                  <Ban className="h-3.5 w-3.5 shrink-0" /> <span>Block from all my shows<span className="block text-[10px] font-normal text-red-200/70">Permanent until you unblock them.</span></span>
                </button>
              )}
              {!mods.some((m) => m.mod_user_id === openUser.id) && openUser.id !== hostId && !removedIds.has(openUser.id) && (
                <button
                  onClick={async () => { if (await promote(openUser)) setOpenUser(null); }}
                  className="flex w-full items-center gap-2 rounded-lg bg-blue-500/15 px-3 py-2 text-xs font-bold text-blue-200 ring-1 ring-blue-500/30 hover:bg-blue-500/25"
                >
                  <Shield className="h-3.5 w-3.5" /> Promote to mod
                </button>
              )}
              <a href={`/seller/${openUser.username}`}
                className="block w-full rounded-lg bg-white/5 px-3 py-2 text-center text-xs font-bold text-white/80 hover:bg-white/10">
                Open profile
              </a>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {openStat && (() => {
        const paidOrders = orders.filter((o) => o.payment_status === "paid");
        const tipActs = activity.filter((a) => a.kind === "tip" || a.kind === "promo");
        const cfg: Record<string, { title: string; body: React.ReactNode; action?: { label: string; onClick: () => void } }> = {
          gross: {
            title: "Gross sales",
            body: (
              <div className="space-y-2">
                <div className="rounded-lg bg-emerald-500/10 px-3 py-2 ring-1 ring-emerald-500/30">
                  <p className="text-[10px] uppercase tracking-wider text-emerald-300/80">Total paid</p>
                  <p className="text-xl font-extrabold text-emerald-200">{fmtMoney(stats.grossSales)}</p>
                  <p className="text-[10px] text-white/60">{paidOrders.length} paid order{paidOrders.length === 1 ? "" : "s"}</p>
                </div>
                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {paidOrders.length === 0
                    ? <p className="text-center text-[11px] text-white/50">No paid orders yet.</p>
                    : paidOrders.slice(0, 20).map((o) => (
                        <button key={o.id} onClick={() => { setOpenStat(null); setOpenOrderId(o.id); }}
                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] hover:bg-white/5">
                          <span className="min-w-0 flex-1 truncate"><span className="font-bold text-primary">@{o.buyer_username}</span> · {o.title}</span>
                          <span className="font-bold tabular-nums text-emerald-300">{fmtMoney(o.amount)}</span>
                        </button>
                      ))}
                </div>
              </div>
            ),
          },
          time: {
            title: "Show time",
            body: (
              <div className="space-y-2 text-[12px]">
                <div className="rounded-lg bg-white/5 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/50">Elapsed</p>
                  <p className="text-xl font-extrabold text-white">{fmtElapsed(showTime)}</p>
                </div>
                <p className="text-white/70">Started: <span className="font-bold text-white">{startedAt ? new Date(startedAt).toLocaleString() : "—"}</span></p>
                <p className="text-white/60">Currently watching: <span className="font-bold text-white">{livePresenceCount}</span></p>
              </div>
            ),
          },
          tips: {
            title: "Tips + Promos",
            body: (
              <div className="space-y-2">
                <div className="rounded-lg bg-purple-500/10 px-3 py-2 ring-1 ring-purple-500/30">
                  <p className="text-[10px] uppercase tracking-wider text-purple-300/80">Total</p>
                  <p className="text-xl font-extrabold text-purple-200">{fmtMoney(stats.tipsAndPromo)}</p>
                </div>
                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {tipActs.length === 0
                    ? <p className="text-center text-[11px] text-white/50">No tips or promos yet.</p>
                    : tipActs.slice(0, 30).map((a) => (
                        <div key={a.id} className="flex items-center justify-between rounded px-2 py-1 text-[11px] text-white/90">
                          <span className="min-w-0 flex-1 truncate">{a.kind === "tip" ? "💝" : "🔥"} {a.text}</span>
                          {typeof a.amount === "number" && <span className="font-bold tabular-nums text-purple-300">{fmtMoney(a.amount)}</span>}
                        </div>
                      ))}
                </div>
              </div>
            ),
          },
          shares: {
            title: "Shares",
            body: (
              <div className="space-y-2 text-[12px]">
                <div className="rounded-lg bg-white/5 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/50">Total shares</p>
                  <p className="text-xl font-extrabold text-white">{shareCount}</p>
                </div>
                <p className="text-white/60">Viewers who shared this stream out (links, social, copy-link). Higher share count = more discovery.</p>
                <button
                  onClick={async () => {
                    const url = `${window.location.origin}/live/${streamId}`;
                    try {
                      if (navigator.share) await navigator.share({ url, title: "Watch live" });
                      else { await navigator.clipboard.writeText(url); toast.success("Link copied"); }
                    } catch {}
                  }}
                  className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground hover:bg-primary/90"
                >Share stream link</button>
              </div>
            ),
          },
          saves: {
            title: "Saves / Bookmarks",
            body: (
              <div className="space-y-2 text-[12px]">
                <div className="rounded-lg bg-white/5 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/50">Bookmarks</p>
                  <p className="text-xl font-extrabold text-white">{stats.bookmarks}</p>
                </div>
                <p className="text-white/60">
                  {scheduledShowId
                    ? "Users who bookmarked this scheduled show. They'll get a reminder when you go live."
                    : "Bookmarks are tracked for scheduled shows. Schedule a show ahead of time to grow this number."}
                </p>
              </div>
            ),
          },
        };
        const c = cfg[openStat];
        return (
          <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onClick={() => setOpenStat(null)}>
            <div role="dialog" aria-label="Watcher actions" className="flex max-h-[85dvh] w-full max-w-xs flex-col overflow-hidden rounded-2xl bg-card p-4 shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-extrabold">{c.title}</p>
                <button onClick={() => setOpenStat(null)} className="rounded-full p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              {c.body}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
