import { PageTitle } from "@/components/PageKit";
import { MessageCircle as HeroIcon } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { MessageCircle, Search, Inbox, Check, X as XIcon, PenSquare, BellOff } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { notifyMessageRequestFn } from "@/lib/commNotify.functions";
import { useInbox } from "@/hooks/useInbox";
import { memberRoles } from "@/lib/memberRoles";
import { useGroupInbox } from "@/hooks/useGroupChat";
import { tx } from "@/lib/phase2Text";
import { useChatAlerts } from "@/hooks/useChatAlerts";
import { GroupInbox } from "@/components/messaging/GroupInbox";
import { fetchMutualFollowIds } from "@/lib/inbox";
import { usePresence } from "@/hooks/useConversationSignals";
import { isMissingSchema, NOT_READY_MSG } from "@/lib/messaging";

export const Route = createFileRoute("/messages/")({
  validateSearch: (search: Record<string, unknown>): { tab?: "groups" | "requests"; new?: "group" } => ({
    ...(search["tab"] === "groups" || search["tab"] === "requests" ? { tab: search["tab"] } : {}),
    ...(search["new"] === "group" ? { new: "group" as const } : {}),
  }),
  component: Messages,
  head: () => ({ meta: [
    { title: "Messages & Groups — PullBid Live" },
    { name: "description", content: "Your private conversations, group chats and message invitations on PullBid Live." },
    { property: "og:title", content: "Messages & Groups — PullBid Live" },
    { property: "og:description", content: "Open your PullBid Live conversations and invited groups." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

function Messages() {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const notifyRequest = useServerFn(notifyMessageRequestFn);
  const search = Route.useSearch();
  const tab: "chats" | "requests" | "groups" = search.tab ?? "chats";
  const setTab = (next: "chats" | "requests" | "groups") => void nav({ to: "/messages", search: next === "chats" ? {} : { tab: next }, replace: true });
  const groups = useGroupInbox(user?.id, "group-list");
  const groupAlerts = groups.rows.reduce((n, g) => n + (g.status === "invited" ? 1 : g.muted ? 0 : g.unread), 0);
  // Opening the Groups tab clears the invitation alerts; the invitations themselves stay until answered.
  useEffect(() => {
    if (!user || tab !== "groups") return;
    void supabase.from("notifications").update({ read: true }).eq("user_id", user.id).eq("read", false).like("link", "/messages?tab=groups%").then(() => {});
  }, [user, tab, groups.rows.length]);
  const chatAlerts = useChatAlerts(user?.id, 0, "messages-page");
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => { if (!user) return setIsOwner(false); let live = true; void memberRoles(user.id).then((r) => { if (live) setIsOwner(r.includes("owner")); }); return () => { live = false; }; }, [user]);
  const [groupCreate, setGroupCreate] = useState(false);
  // The Create menu opens Messages with the new-group form already showing.
  useEffect(() => { if (search.new === "group" && groups.status === "ok") { setGroupCreate(true); void nav({ to: "/messages", search: { tab: "groups" }, replace: true }); } }, [search.new, groups.status, nav]);
  const { threads, requests, reload: load } = useInbox(user?.id, "dm-list");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTarget, setComposeTarget] = useState<{ id: string; username: string } | null>(null);
  const [composeMsg, setComposeMsg] = useState("");
  // History search across every conversation the member is part of.
  const [findOpen, setFindOpen] = useState(false);
  const [find, setFind] = useState({ q: "", person: "", from: "", to: "", type: "all" });
  const [found, setFound] = useState<any[] | null>(null);
  const [finding, setFinding] = useState(false);
  const presence = usePresence(threads.map((t) => t.uid));

  // Members who follow each other go straight to the conversation; nobody has to accept anything.
  async function openIfMutual(otherId: string) {
    if (!user || !(await fetchMutualFollowIds(user.id, [otherId])).has(otherId)) return false;
    setComposeOpen(false); setComposeTarget(null); setComposeMsg(""); setQuery(""); setResults([]);
    nav({ to: "/messages/$userId", params: { userId: otherId } });
    return true;
  }

  useEffect(() => {
    if (!query.trim()) return setResults([]);
    (supabase.rpc as any)("search_public_profiles", { _query: query, _limit: 8 })
      .then(({ data }: any) => setResults(((data || []) as any[]).filter((p) => p.id !== user?.id)));
  }, [query, user]);

  async function runFind(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setFinding(true);
    let query = (supabase as any).from("direct_messages").select("*").or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
      .order("created_at", { ascending: false }).limit(50);
    const words = find.q.trim().replace(/[%_,()]/g, " ").trim();
    if (words) query = query.ilike("content", `%${words}%`);
    if (find.from) query = query.gte("created_at", new Date(`${find.from}T00:00:00`).toISOString());
    if (find.to) query = query.lte("created_at", new Date(`${find.to}T23:59:59`).toISOString());
    const person = find.person.trim().replace(/^@/, "").toLowerCase();
    const ids = person ? threads.filter((t) => String(t.profile?.username || "").toLowerCase().includes(person)).map((t) => t.uid) : null;
    if (ids && !ids.length) { setFound([]); setFinding(false); return; }
    if (ids) query = query.or(`sender_id.in.(${ids.join(",")}),recipient_id.in.(${ids.join(",")})`);
    const advanced = find.type !== "all";
    if (find.type === "voice") query = query.eq("kind", "voice");
    else if (find.type === "image" || find.type === "video") query = query.eq("kind", "attachment").like("attachment->>mime", `${find.type}/%`);
    else if (find.type === "document") query = query.eq("kind", "attachment").eq("attachment->>mime", "application/pdf");
    const { data, error } = await query;
    setFinding(false);
    if (error) { setFound([]); return toast.error(advanced && isMissingSchema(error) ? NOT_READY_MSG : error.message); }
    setFound(((data as any[]) || []).filter((m) => !m.deleted_at));
  }

  async function sendRequest(otherId: string, otherName: string, message?: string) {
    if (!user || !profile) return;
    const msg = (message || "").trim() || null;
    if (await openIfMutual(otherId)) return;
    // Check if pair already exists
    const { data: existing } = await supabase.from("message_requests").select("*")
      .or(`and(sender_id.eq.${user.id},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${user.id})`)
      .maybeSingle();
    if (existing) {
      if (existing.status === "accepted") { nav({ to: "/messages/$userId", params: { userId: otherId } }); return; }
      if (existing.status === "pending") {
        if (existing.sender_id === user.id) {
          const last = new Date(existing.last_request_at).getTime();
          if (Date.now() - last < 24 * 60 * 60 * 1000) return toast.error("Request already pending — try again later");
          await supabase.from("message_requests").update({ last_request_at: new Date().toISOString(), ...(msg ? { request_message: msg } as any : {}) }).eq("id", existing.id);
          return toast.success("Request resent");
        } else {
          return toast.message("They already sent you a request — check Requests tab");
        }
      }
      if (existing.status === "declined") return toast.error("Request was declined");
    }
    const { error } = await supabase.from("message_requests").insert({
      sender_id: user.id, sender_username: profile.username, recipient_id: otherId,
      ...(msg ? { request_message: msg } as any : {}),
    } as any);
    if (error) return toast.error(error.message);
    void notifyRequest({ data: { otherId } }).catch(() => {});
    toast.success("Request sent");
    setQuery(""); setResults([]); setComposeMsg(""); setComposeTarget(null);
  }

  async function respondRequest(req: any, accept: boolean) {
    const { error } = await supabase.from("message_requests").update({ status: accept ? "accepted" : "declined" }).eq("id", req.id);
    if (error) return toast.error(error.message);
    void notifyRequest({ data: { otherId: req.sender_id } }).catch(() => {});
    if (accept) nav({ to: "/messages/$userId", params: { userId: req.sender_id } });
    else load();
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">Messages</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in to chat with sellers and collectors.</p>
        <Link to="/auth" search={{ returnTo: "/messages" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign In</Link>
      </div>
    </AppShell>
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-4 py-4">
        <div className="pb-hero mb-4 flex items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <PageTitle icon={HeroIcon} tone="highlight" title={<>Messages</>} subtitle={<>{threads.length} chat{threads.length !== 1 ? "s" : ""} · {requests.length} request{requests.length !== 1 ? "s" : ""}</>} />
          </div>
          <button
            onClick={() => { setComposeOpen(true); setQuery(""); setResults([]); }}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground shadow-[var(--shadow-primary)] transition active:scale-[0.98]"
          >
            <PenSquare className="h-3.5 w-3.5" /> Compose
          </button>
        </div>
        <div className="sticky top-0 z-20 -mx-4 mb-3 flex gap-1 border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          <button onClick={() => setTab("chats")} className={`flex-1 rounded-full py-1.5 text-sm font-bold transition ${tab === "chats" ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>Chats</button>
          <button onClick={() => setTab("groups")} className={`flex-1 rounded-full py-1.5 text-sm font-bold transition ${tab === "groups" ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>
            Groups {groupAlerts > 0 && <span className="ml-1 rounded-full bg-live px-1.5 text-[10px] text-live-foreground">{groupAlerts > 99 ? "99+" : groupAlerts}</span>}
          </button>
          <button onClick={() => setTab("requests")} className={`flex-1 rounded-full py-1.5 text-sm font-bold transition ${tab === "requests" ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>
            Requests {requests.length > 0 && <span className="ml-1 rounded-full bg-live px-1.5 text-[10px] text-live-foreground">{requests.length}</span>}
          </button>
        </div>



        {tab === "groups" ? (
          <GroupInbox userId={user.id} isOwner={isOwner} inbox={groups} reload={groups.reload} createOpen={groupCreate} onCreateOpen={setGroupCreate} />
        ) : tab === "chats" ? (
          <>
            {chatAlerts.alerts.length > 0 && (
              <ul data-testid="message-alerts" aria-label={tx("Message alerts")} className="mb-3 space-y-1">
                {chatAlerts.alerts.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <Link to={(a.link ?? "/messages") as never} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-xl bg-gold/10 px-3 py-2 text-xs ring-1 ring-gold/30 hover:bg-gold/15">
                      <span className="h-2 w-2 rounded-full bg-gold" aria-hidden="true" /><span className="truncate">{a.body}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="mb-3">
              <button onClick={() => { setFindOpen((v) => !v); setFound(null); }} className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground ring-1 ring-border hover:text-foreground">
                <Search className="h-3.5 w-3.5" /> {findOpen ? "Close search" : "Search message history"}
              </button>
              {findOpen && (
                <form onSubmit={runFind} className="mt-2 space-y-2 pb-panel p-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value })} placeholder="Words" aria-label="Words to find" className="min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
                    <input value={find.person} onChange={(e) => setFind({ ...find, person: e.target.value })} placeholder="Person (username)" aria-label="Person" className="min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input type="date" value={find.from} onChange={(e) => setFind({ ...find, from: e.target.value })} aria-label="From date" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs" />
                    <input type="date" value={find.to} onChange={(e) => setFind({ ...find, to: e.target.value })} aria-label="To date" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs" />
                    <select value={find.type} onChange={(e) => setFind({ ...find, type: e.target.value })} aria-label="Attachment type" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs">
                      <option value="all">All types</option><option value="image">Photos</option><option value="video">Videos</option><option value="document">Documents</option><option value="voice">Voice</option>
                    </select>
                  </div>
                  <button disabled={finding} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50">{finding ? "Searching…" : "Search"}</button>
                  {found && (
                    <div className="space-y-1 pt-1">
                      {found.length === 0 && <p className="text-xs text-muted-foreground">No messages match.</p>}
                      {found.map((m) => {
                        const otherId = m.sender_id === user.id ? m.recipient_id : m.sender_id;
                        const name = threads.find((t) => t.uid === otherId)?.profile?.username || (m.sender_id === user.id ? "user" : m.sender_username) || "user";
                        return (
                          <Link key={m.id} to="/messages/$userId" params={{ userId: otherId }} className="block rounded-lg bg-muted px-3 py-2">
                            <p className="text-[11px] text-muted-foreground">@{name} · {new Date(m.created_at).toLocaleDateString()} · {m.sender_id === user.id ? "you wrote" : "they wrote"}</p>
                            <p className="line-clamp-2 text-sm">{m.content}</p>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </form>
              )}
            </div>
            {threads.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No conversations yet</p>}
            <div className="space-y-2">
              {threads.map((t) => (
                <Link key={t.uid} to="/messages/$userId" params={{ userId: t.uid }} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 pb-panel p-3">
                  <div className="relative flex h-10 w-10 items-center justify-center rounded-full bg-primary/20">
                    <MessageCircle className="h-5 w-5" />
                    {presence[t.uid]?.online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-card" aria-label="Online" />}
                  </div>
                  <div className="min-w-0">
                    <p className={`truncate text-sm ${t.unread ? "font-bold" : "font-semibold"}`}>@{t.profile?.username || "user"}{t.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label="Muted" />}</p>
                    <p className={`line-clamp-1 text-xs ${t.unread ? "text-foreground" : "text-muted-foreground"}`}>{t.msg.deleted_at ? tx("This message was unsent") : t.msg.content}</p>
                  </div>
                  {t.pending && !t.unread && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Request sent</span>}
                  {t.unread > 0 && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground" aria-label={`${t.unread} unread`}>{t.unread}</span>}
                </Link>
              ))}
            </div>
          </>
        ) : (
          <>
            {requests.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground"><Inbox className="mx-auto mb-2 h-6 w-6" />No pending requests</p>}
            <div className="space-y-2">
              {requests.map((r) => (
                <div key={r.id} className="flex items-start gap-3 pb-panel p-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20"><MessageCircle className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">@{r.sender_username}</p>
                    {r.request_message && <p className="mt-0.5 line-clamp-3 text-xs text-muted-foreground">"{r.request_message}"</p>}
                  </div>
                  <button onClick={() => respondRequest(r, true)} aria-label={`Accept request from @${r.sender_username}`} className="rounded-full bg-primary p-2 text-primary-foreground"><Check className="h-4 w-4" /></button>
                  <button onClick={() => respondRequest(r, false)} aria-label={`Decline request from @${r.sender_username}`} className="rounded-full bg-muted p-2"><XIcon className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => { setComposeOpen(false); setComposeTarget(null); setComposeMsg(""); }}>
          <div className="w-full max-w-md space-y-3 pb-panel p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-bold">{composeTarget ? `Message @${composeTarget.username}` : "New message"}</p>
              <button onClick={() => { setComposeOpen(false); setComposeTarget(null); setComposeMsg(""); }}><XIcon className="h-4 w-4" /></button>
            </div>
            {!composeTarget ? (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by username..."
                    className="w-full rounded-xl bg-input py-2 pl-9 pr-3 text-sm outline-none"
                  />
                </div>
                <div className="max-h-72 space-y-1 overflow-y-auto">
                  {query.trim() && results.length === 0 && (
                    <p className="py-6 text-center text-xs text-muted-foreground">No users found</p>
                  )}
                  {results.map((p) => (
                    <button
                      key={p.id}
                      onClick={async () => { if (!(await openIfMutual(p.id))) setComposeTarget({ id: p.id, username: p.username }); }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                    >
                      <span>@{p.username}</span>
                      <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-semibold text-primary">Select</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">Add an optional intro so they know who you are. They'll see this with your request.</p>
                <textarea
                  autoFocus
                  value={composeMsg}
                  onChange={(e) => setComposeMsg(e.target.value.slice(0, 280))}
                  placeholder="Hey! Saw your stream — wanted to chat about that Charizard…"
                  rows={4}
                  className="w-full resize-none rounded-xl bg-input p-3 text-sm outline-none"
                />
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <button onClick={() => setComposeTarget(null)} className="rounded-full bg-muted px-3 py-1 font-bold">← Back</button>
                  <span>{composeMsg.length}/280</span>
                </div>
                <button
                  onClick={async () => {
                    await sendRequest(composeTarget.id, composeTarget.username, composeMsg);
                    setComposeOpen(false);
                  }}
                  className="w-full rounded-xl bg-primary py-2.5 text-sm font-bold text-primary-foreground"
                >
                  Send request
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}

