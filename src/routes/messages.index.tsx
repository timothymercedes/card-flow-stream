import { PageTitle } from "@/components/PageKit";
import { MessageCircle as HeroIcon } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Archive, MessageCircle, Search, Inbox, Check, Users, X as XIcon, PenSquare, BellOff } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { notifyMessageRequestFn } from "@/lib/commNotify.functions";
import { useInbox } from "@/hooks/useInbox";
import { useGroupInbox } from "@/hooks/useGroupChat";
import { tx } from "@/lib/phase2Text";
import { useChatAlerts } from "@/hooks/useChatAlerts";
import { CreateGroupDialog, GROUPS_OFF_TEXT, groupOutcome } from "@/components/messaging/GroupInbox";
import { GroupAvatar } from "@/components/messaging/GroupAvatar";
import { StorageImage } from "@/components/StorageMedia";
import { groupDb } from "@/hooks/useGroupChat";
import { answerGroupInvite, loadGroupPictures, splitInbox } from "@/lib/groupChat";
import { chatMatches, chatPreview, countLabel, groupListName, listTime, mergeChats } from "@/lib/unifiedInbox";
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
    { title: "Messages — PullBid Live" },
    { name: "description", content: "Your private conversations, group chats and message invitations on PullBid Live." },
    { property: "og:title", content: "Messages — PullBid Live" },
    { property: "og:description", content: "Open your PullBid Live conversations and invited groups." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

function Messages() {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const notifyRequest = useServerFn(notifyMessageRequestFn);
  const search = Route.useSearch();
  const { threads, requests, unread: dmUnread, ready: dmReady, reload: load } = useInbox(user?.id, "dm-list");
  // One count source for this page, the header, the phone bar and the floating bubble.
  const chatAlerts = useChatAlerts(user?.id, dmUnread, "messages-page", requests.length);
  const groups = chatAlerts.groups;
  const groupParts = splitInbox(groups.rows);
  // Messages has two tabs only. Older links to the former Groups tab still work: an invitation link opens Requests.
  const tab: "chats" | "requests" = search.tab === "requests" || (search.tab === "groups" && groupParts.invitations.length > 0) ? "requests" : "chats";
  const setTab = (next: "chats" | "requests") => void nav({ to: "/messages", search: next === "chats" ? {} : { tab: next }, replace: true });
  const [groupCreate, setGroupCreate] = useState(false);
  // The Create menu opens Messages with the new-group form already showing.
  useEffect(() => { if (search.new === "group" && groups.status === "ok") { setGroupCreate(true); void nav({ to: "/messages", search: {}, replace: true }); } }, [search.new, groups.status, nav]);
  const [showArchived, setShowArchived] = useState(false);
  const [listQuery, setListQuery] = useState("");
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [inviterNames, setInviterNames] = useState<Record<string, string>>({});
  const joined = groups.rows.filter((r) => r.status === "active").map((r) => r.group_id).sort().join(",");
  useEffect(() => {
    if (!joined) { setPictures({}); return; }
    let live = true;
    void loadGroupPictures(groupDb, joined.split(",")).then((r) => { if (live && r.status === "ok") setPictures(Object.fromEntries((r.value ?? []).flatMap((g) => g.picture_path ? [[g.id, g.picture_path]] : []))); });
    return () => { live = false; };
  }, [joined]);
  const inviters = groupParts.invitations.map((i) => i.invited_by).filter((v): v is string => !!v).sort().join(",");
  useEffect(() => {
    if (!inviters) return;
    let live = true;
    (supabase.rpc as any)("public_profiles_by_ids", { _ids: inviters.split(",") })
      .then(({ data }: any) => { if (live) setInviterNames(Object.fromEntries(((data ?? []) as any[]).map((p) => [p.id, p.username]))); });
    return () => { live = false; };
  }, [inviters]);
  useEffect(() => { setListQuery(""); setShowArchived(false); }, [user?.id]);
  const chatRows = mergeChats(threads, groups.rows, showArchived).filter((r) => chatMatches(r, listQuery));
  const totalChats = threads.length + groupParts.groups.length;
  // "No conversations yet" is only said once both kinds have really been read.
  const listLoading = !dmReady || groups.status === "loading";
  async function answerInvite(groupId: string, accept: boolean) {
    if (!groupOutcome(await answerGroupInvite(groupDb, groupId, accept), accept ? "You joined the group" : "Invitation declined")) return;
    groups.reload();
    // An accepted invitation is a conversation: open it, and it now sits in Chats.
    if (accept) void nav({ to: "/messages/group/$groupId", params: { groupId } });
  }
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
    // Accepting goes through the database so the intro message joins the conversation history and it never disappears.
    const { error } = accept
      ? await (supabase.rpc as any)("accept_message_request", { _request: req.id })
      : await supabase.from("message_requests").update({ status: "declined" }).eq("id", req.id);
    if (error) return toast.error(error.message);
    load();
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
            <PageTitle icon={HeroIcon} tone="highlight" title={<>Messages</>} subtitle={<>{totalChats} chat{totalChats !== 1 ? "s" : ""} · {chatAlerts.requests} request{chatAlerts.requests !== 1 ? "s" : ""}</>} />
          </div>
          <button
            onClick={() => { setComposeOpen(true); setQuery(""); setResults([]); }}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground shadow-[var(--shadow-primary)] transition active:scale-[0.98]"
          >
            <PenSquare className="h-3.5 w-3.5" /> Compose
          </button>
        </div>
        <div className="sticky top-0 z-20 -mx-4 mb-3 flex gap-1 border-b border-border/60 bg-background/85 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          <button onClick={() => setTab("chats")} data-testid="tab-chats" aria-pressed={tab === "chats"} aria-label={chatAlerts.chats > 0 ? `Chats, ${chatAlerts.chats} unread` : "Chats"} className={`flex-1 rounded-full py-1.5 text-sm font-bold transition ${tab === "chats" ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>
            Chats{chatAlerts.chats > 0 && <span data-testid="chats-count" aria-hidden="true"> ({countLabel(chatAlerts.chats)})</span>}
          </button>
          <button onClick={() => setTab("requests")} data-testid="tab-requests" aria-pressed={tab === "requests"} aria-label={chatAlerts.requests > 0 ? `Requests, ${chatAlerts.requests} waiting` : "Requests"} className={`flex-1 rounded-full py-1.5 text-sm font-bold transition ${tab === "requests" ? "bg-primary text-primary-foreground shadow-[var(--shadow-primary)]" : "bg-card/60 text-muted-foreground ring-1 ring-border/60 hover:bg-card hover:text-foreground"}`}>
            Requests{chatAlerts.requests > 0 && <span data-testid="requests-count" aria-hidden="true"> ({countLabel(chatAlerts.requests)})</span>}
          </button>
        </div>

        {tab === "chats" ? (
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
            <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <div className="relative min-w-0">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <input type="search" maxLength={120} value={listQuery} onChange={(e) => setListQuery(e.target.value)} aria-label="Search chats and groups" placeholder="Search chats and groups"
                  className="w-full min-w-0 rounded-xl bg-input py-2 pl-9 pr-3 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
              </div>
              {(groupParts.archivedCount > 0 || showArchived) && (
                <button onClick={() => setShowArchived((v) => !v)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-card px-3 text-xs font-semibold text-muted-foreground ring-1 ring-border hover:text-foreground">
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />{showArchived ? tx("Back to chats") : tx("Archived ({{label}})", { label: groupParts.archivedCount })}
                </button>
              )}
            </div>
            {groups.status === "error" && <p role="alert" className="mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{tx("Groups could not be loaded.")} <button onClick={() => groups.reload()} className="font-bold underline">{tx("Try again")}</button></p>}
            {listLoading && chatRows.length === 0 && <div aria-busy="true" aria-label="Loading your conversations" className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="pb-panel h-16 animate-pulse" />)}</div>}
            {!listLoading && chatRows.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{listQuery.trim() ? "No conversations match." : showArchived ? tx("No archived groups") : "No conversations yet"}</p>}
            <ul className="space-y-2" data-testid="chat-list">
              {chatRows.map((row) => {
                const preview = chatPreview(row, tx("This message was unsent"));
                const time = listTime(row.at);
                const body = (name: string, fallback: string) => (
                  <>
                    <div className="min-w-0">
                      <p className={`truncate text-sm ${row.unread ? "font-bold" : "font-semibold"}`}>{name}{row.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label="Muted" />}</p>
                      <p className={`line-clamp-1 text-xs ${row.unread ? "text-foreground" : "text-muted-foreground"}`}>{preview || fallback}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {time && <time dateTime={row.at ?? undefined} className="text-[10px] text-muted-foreground">{time}</time>}
                      {row.kind === "dm" && row.thread.pending && !row.unread && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Request sent</span>}
                      {row.unread > 0 && <span data-testid="row-unread" className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground" aria-label={`${row.unread} unread`}>{countLabel(row.unread)}</span>}
                    </div>
                  </>
                );
                if (row.kind === "group") return (
                  <li key={row.key}>
                    <Link to="/messages/group/$groupId" params={{ groupId: row.group.group_id }} data-chat-kind="group" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 pb-panel p-3">
                      <GroupAvatar groupId={row.group.group_id} picturePath={pictures[row.group.group_id]} name={row.group.name} />
                      {body(groupListName(row.group.name), tx("{{label}} members", { label: row.group.member_count }))}
                    </Link>
                  </li>
                );
                const t = row.thread;
                return (
                  <li key={row.key}>
                    <Link to="/messages/$userId" params={{ userId: t.uid }} data-chat-kind="dm" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 pb-panel p-3">
                      <div className="relative h-10 w-10 shrink-0">
                        <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-primary/20 text-sm font-bold text-primary">
                          {t.profile?.avatar_url ? <StorageImage src={t.profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (t.profile?.username?.[0] || "U").toUpperCase()}
                        </span>
                        {presence[t.uid]?.online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-card" aria-label="Online" />}
                      </div>
                      {body(`@${t.profile?.username || "user"}`, "")}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            {chatAlerts.requests === 0 && <p className="py-12 text-center text-sm text-muted-foreground"><Inbox className="mx-auto mb-2 h-6 w-6" />No pending requests</p>}
            {groupParts.invitations.length > 0 && (
              <section aria-label={tx("Group invitations")} className="mb-3 space-y-2">
                <h2 className="text-xs font-bold uppercase tracking-wide text-gold">{tx("Group invitations")}</h2>
                {groupParts.invitations.map((i) => (
                  <div key={i.group_id} data-testid="group-invitation" className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 pb-panel p-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"><Users className="h-5 w-5" aria-hidden="true" /></div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{groupListName(i.name)}</p>
                      <p className="truncate text-xs text-muted-foreground">{i.invited_by && inviterNames[i.invited_by] ? tx("Invited by @{{label}}", { label: inviterNames[i.invited_by] }) : tx("Group invitation")} · {tx("{{label}} members", { label: i.member_count })}</p>
                    </div>
                    <button onClick={() => void answerInvite(i.group_id, true)} aria-label={tx("Join {{label}}", { label: i.name })} className="rounded-full bg-primary p-2 text-primary-foreground"><Check className="h-4 w-4" /></button>
                    <button onClick={() => void answerInvite(i.group_id, false)} aria-label={tx("Decline {{label}}", { label: i.name })} className="rounded-full bg-muted p-2"><XIcon className="h-4 w-4" /></button>
                  </div>
                ))}
              </section>
            )}
            {requests.length > 0 && groupParts.invitations.length > 0 && <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-gold">Message requests</h2>}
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

      <CreateGroupDialog userId={user.id} open={groupCreate} onOpenChange={setGroupCreate} onCreated={() => groups.reload()} />
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => { setComposeOpen(false); setComposeTarget(null); setComposeMsg(""); }}>
          <div className="w-full max-w-md space-y-3 pb-panel p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-bold">{composeTarget ? `Message @${composeTarget.username}` : "New message"}</p>
              <button onClick={() => { setComposeOpen(false); setComposeTarget(null); setComposeMsg(""); }}><XIcon className="h-4 w-4" /></button>
            </div>
            {!composeTarget ? (
              <>
                <button type="button" data-testid="compose-new-group"
                  onClick={() => { setComposeOpen(false); if (groups.status === "unavailable") toast.message(tx(GROUPS_OFF_TEXT)); else setGroupCreate(true); }}
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl bg-gold/10 px-3 py-2.5 text-left ring-1 ring-gold/30 hover:bg-gold/15">
                  <Users className="h-5 w-5 text-gold" aria-hidden="true" />
                  <span className="min-w-0"><span className="block text-sm font-bold">{tx("New group")}</span><span className="block truncate text-xs text-muted-foreground">Chat with several members at once</span></span>
                </button>
                <p className="text-xs font-semibold text-muted-foreground">Or message one person</p>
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

