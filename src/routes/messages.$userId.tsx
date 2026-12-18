import { AppShell } from "@/components/AppShell";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  AlertTriangle, ArrowLeft, BellOff, Check, Lock, MoreVertical, Palette, Paperclip, Search, Send, Undo2, UserX, X,
} from "lucide-react";
import { toast } from "sonner";
import { confirmOffPlatform } from "@/lib/offPlatformGuard";
import { ReportDialog } from "@/components/ReportDialog";
import { useRealtimeChannel } from "@/lib/realtime";
import { noteMessageArrived, noteMessageSent } from "@/lib/perfMonitor";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmojiPicker } from "@/components/messaging/EmojiPicker";
import { StickerPicker } from "@/components/messaging/StickerPicker";
import { GifMessage, GifPicker } from "@/components/messaging/GifPicker";
import { ChatCallCard } from "@/components/messaging/ChatCall";
import { CallButtons } from "@/components/calls/CallButtons";
import { callIdFromMessage } from "@/lib/chatCall";
import { gifIdFromMessage, gifMessage } from "@/lib/gifs";
import { MessageAttachment, VoiceRecorder, uploadMessageFile } from "@/components/messaging/media";
import { ContextCard, parseContext } from "@/components/messaging/ContextCard";
import { MessagePostCard } from "@/components/PostShare";
import { parseSharedPostLink } from "@/lib/postShare";
import { useConversationSignals } from "@/hooks/useConversationSignals";
import { useMemberActivity } from "@/hooks/useMemberActivity";
import { notifyDirectMessageFn, notifyReactionFn } from "@/lib/commNotify.functions";
import {
  ATTACHMENT_ACCEPT, CONVERSATION_THEMES, NOT_READY_MSG, attachmentKindOf, attachmentProblem,
  isEmojiOnly, isMissingSchema, lastActiveLabel, outsideLinks, receiptState, safetyNotice, themeFor, type ThemeKey,
  requestState,
} from "@/lib/messaging";
import { fetchMutualFollowIds } from "@/lib/inbox";
import { canEditOwn, canUnsendOwn, messageActions, startsNewDay, type MessageAction } from "@/lib/messageRules";
import { DaySeparator, ForwardDialog, MessageMenu, MessageMeta, PastedPhoto, copyText, hideForMe, pastedImage, useHiddenMessages, useMessageClock, usePressMenu } from "@/components/messaging/MessageParts";
import { tx } from "@/lib/phase2Text";

export const Route = createFileRoute("/messages/$userId")({
  validateSearch: (s: Record<string, unknown>): { ctx?: string } => (typeof s["ctx"] === "string" ? { ctx: s["ctx"] } : {}),
  component: ChatThread,
  head: () => ({ meta: [
    { title: "Private Conversation — PullBid Live" },
    { name: "description", content: "Your private PullBid Live conversation, shared posts and item links." },
    { property: "og:title", content: "Private Conversation — PullBid Live" },
    { property: "og:description", content: "Continue a private member conversation on PullBid Live." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
});

type Msg = {
  id: string; sender_id: string; recipient_id: string; content: string; created_at: string; read?: boolean | null;
  kind?: string | null; attachment?: any; reply_to_id?: string | null; context_type?: string | null; context_id?: string | null;
  edited_at?: string | null; deleted_at?: string | null; delivered_at?: string | null; read_at?: string | null;
  safety_flag?: string | null; _optimistic?: boolean;
};
type Reaction = { message_id: string; user_id: string; emoji: string };
type TypeFilter = "all" | "image" | "video" | "document" | "voice" | "link";

function ChatThread() {
  const { userId } = Route.useParams();
  const { ctx } = Route.useSearch();
  const { user, profile } = useAuth();
  const [other, setOther] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [settings, setSettings] = useState<{ muted: boolean; theme: string | null }>({ muted: false, theme: null });
  const [menuId, setMenuId] = useState<string | null>(null);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [forwardText, setForwardText] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [pasted, setPasted] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { hidden, hide } = useHiddenMessages(user?.id, "dm");
  const press = usePressMenu(setMenuId);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [context, setContext] = useState(() => parseContext(ctx));
  const [searchOpen, setSearchOpen] = useState(false);
  const [recBusy, setRecBusy] = useState(false);
  const [q, setQ] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const didInitialScroll = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const notifyDm = useServerFn(notifyDirectMessageFn);
  const notifyReact = useServerFn(notifyReactionFn);
  const { signal, send: sendSignal } = useConversationSignals(user?.id, userId, !blockedByMe);
  // The same shared activity record every profile picture uses; hidden members give no status line at all.
  const activity = useMemberActivity(userId);
  const presence = activity.state === "none" ? undefined : { online: activity.state === "active" || activity.state === "live", last_active_at: activity.lastSeen };
  const theme = themeFor(settings.theme);
  const db = supabase as any;
  const pair = user ? `and(sender_id.eq.${user.id},recipient_id.eq.${userId}),and(sender_id.eq.${userId},recipient_id.eq.${user.id})` : "";

  useEffect(() => { setContext(parseContext(ctx)); }, [ctx]);
  useEffect(() => {
    (supabase.rpc as any)("public_profiles_by_ids", { _ids: [userId] }).then(({ data }: any) => setOther((data && data[0]) || null));
  }, [userId]);

  const loadReactions = useCallback(async (ids: string[]) => {
    if (!ids.length) return setReactions([]);
    const { data, error } = await db.from("message_reactions").select("message_id, user_id, emoji").eq("scope", "dm").in("message_id", ids.slice(-150));
    if (!error) setReactions(data ?? []);
  }, [db]);

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await db.from("direct_messages").select("*").or(pair).order("created_at", { ascending: false }).limit(500);
    const rows: Msg[] = [...(data ?? [])].reverse();
    setMessages(rows);
    void loadReactions(rows.map((m) => m.id));
  }, [user, db, pair, loadReactions]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase.from("message_requests").select("*").or(pair).maybeSingle();
      // Allowed when accepted, or when you sent the pending request (your first messages are the request). The database enforces the same rule.
      // Members who follow each other need no request: one waiting for you is accepted here, with your own permission.
      // Neither does a conversation already under way: the member the request went to has written to its sender.
      const answered = data?.status === "pending"
        && !!(await db.from("direct_messages").select("id").eq("sender_id", data.recipient_id).eq("recipient_id", data.sender_id).limit(1)).data?.length;
      const mutual = data?.status === "pending" && (answered || (await fetchMutualFollowIds(user.id, [userId])).has(userId));
      const state = requestState(data, user.id, mutual);
      if (state.acceptNow && data) {
        const { error } = await (supabase.rpc as any)("accept_message_request", { _request: data.id });
        if (!error) void load();
        if (error) state.canSend = false;
      }
      setWaiting(state.waiting);
      setAccepted(state.canSend);
    })();
    void load();
    db.from("user_blocks").select("blocker_id").eq("blocker_id", user.id).eq("blocked_id", userId).maybeSingle().then(({ data }: any) => setBlockedByMe(!!data));
    db.from("dm_conversation_settings").select("muted, theme").eq("user_id", user.id).eq("other_id", userId).maybeSingle()
      .then(({ data }: any) => { if (data) setSettings({ muted: !!data.muted, theme: data.theme ?? null }); });
  }, [user, userId, pair, load, db]);

  // Mark this conversation read. Whether the sender sees "Read" is decided by the database from both people's privacy choice.
  const lastIncoming = messages.filter((m) => m.sender_id === userId).at(-1)?.id;
  useEffect(() => {
    if (!user || !lastIncoming) return;
    (supabase.rpc as any)("dm_mark_read", { _other: userId }).then(() => {});
  }, [user, userId, lastIncoming]);
  // Opening the conversation clears its own message alerts (messages, replies, reactions). General notifications are never touched here.
  useEffect(() => {
    if (!user) return;
    supabase.from("notifications").update({ read: true }).eq("user_id", user.id).eq("read", false).like("link", `/messages/${userId}%`).then(() => {});
  }, [user, userId, messages.length, reactions.length]);

  useRealtimeChannel({ name: `dm-${user?.id ?? "anon"}-${userId}`, enabled: !!user }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "direct_messages" } as any, (p: any) => {
      const m = p.new as Msg;
      if (!user || !m?.id) return;
      if (p.eventType === "INSERT") noteMessageArrived(m.id, "direct");
      if (!((m.sender_id === user.id && m.recipient_id === userId) || (m.sender_id === userId && m.recipient_id === user.id))) return;
      setMessages((prev) => {
        if (prev.some((x) => x.id === m.id)) return prev.map((x) => (x.id === m.id ? { ...x, ...m, _optimistic: false } : x));
        return [...prev, m];
      });
    })
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "message_reactions" } as any, () => {
      setMessages((prev) => { void loadReactions(prev.map((m) => m.id)); return prev; });
    }));

  useEffect(() => {
    if (!messages.length || searchOpen) return;
    endRef.current?.scrollIntoView({ behavior: didInitialScroll.current ? "smooth" : "auto" });
    didInitialScroll.current = true;
  }, [messages.length, searchOpen]);

  const canSend = accepted !== false && !blockedByMe;

  async function deliver(row: Partial<Msg> & { content: string; kind: string }, optimisticExtra: Partial<Msg> = {}) {
    if (!user) return false;
    const id = crypto.randomUUID();
    noteMessageSent(id);
    // The server stamps the real sender name; this is only a stand-in while the profile is still loading.
    const base = { id, sender_id: user.id, sender_username: profile?.username || "user", recipient_id: userId, content: row.content };
    const full = {
      ...base, kind: row.kind, attachment: row.attachment ?? null, reply_to_id: replyTo?.id ?? null,
      context_type: context?.type ?? null, context_id: context?.id ?? null,
    };
    setMessages((prev) => [...prev, { ...full, ...optimisticExtra, created_at: new Date().toISOString(), _optimistic: true } as Msg]);
    // The first message doubles as the message request: the database creates it, and only when one is needed
    // (never between staff or the buyer and seller of an order).
    let { error } = await db.from("direct_messages").insert(full);
    // Until the database update is applied only plain text can be stored.
    if (error && isMissingSchema(error)) error = row.kind === "text" || row.kind === "emoji" ? (await db.from("direct_messages").insert(base)).error : { message: NOT_READY_MSG };
    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      toast.error(error.message);
      return false;
    }
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, _optimistic: false } : m)));
    setReplyTo(null); setContext(null);
    void notifyDm({ data: { messageId: id } }).catch(() => {});
    return true;
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if (!content || !user || sending) return;
    if (!canSend) return toast.error("You can't message this person right now");
    if (!confirmOffPlatform(content)) return;
    if (outsideLinks(content).length && !window.confirm("Your message has a link to another site. Links are shown with a safety warning. Send it?")) return;
    setInput(""); sendSignal("idle"); setSending(true);
    try {
      if (editing) {
        const target = editing; setEditing(null);
        if (!canEditOwn(target)) { toast.error(tx("Messages can be edited for 3 minutes")); return; }
        const { error } = await (supabase.rpc as any)("dm_edit", { _id: target.id, _content: content });
        if (error) { setInput(content); return toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message); }
        setMessages((prev) => prev.map((m) => (m.id === target.id ? { ...m, content, edited_at: new Date().toISOString() } : m)));
      } else if (!(await deliver({ content, kind: isEmojiOnly(content) ? "emoji" : "text" }))) setInput(content);
    } finally { setSending(false); }
  }

  async function sendFile(file: File) {
    if (!user) return;
    const problem = attachmentProblem(file);
    if (problem) return toast.error(problem);
    setSending(true);
    try {
      const path = await uploadMessageFile(user.id, file, file.type);
      const kind = attachmentKindOf(file.type);
      await deliver(
        { content: kind === "image" ? "📷 Photo" : kind === "video" ? "🎬 Video" : "📄 Document", kind: "attachment", attachment: { path, mime: file.type, size: file.size, name: file.name.slice(0, 120) } },
        { attachment: { mime: file.type, name: file.name, _localUrl: URL.createObjectURL(file) } },
      );
    } catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); }
    finally { setSending(false); }
  }

  async function sendVoice(blob: Blob, mime: string, seconds: number) {
    if (!user) return;
    setSending(true);
    try {
      const path = await uploadMessageFile(user.id, blob, mime);
      await deliver(
        { content: "🎤 Voice message", kind: "voice", attachment: { path, mime, size: blob.size, duration: Math.round(seconds * 10) / 10 } },
        { attachment: { mime, duration: seconds, _localUrl: URL.createObjectURL(blob) } },
      );
    } catch (err) { toast.error(err instanceof Error ? err.message : "Couldn't send the voice message"); }
    finally { setSending(false); }
  }

  async function unsend(m: Msg) {
    if (!canUnsendOwn(m)) return toast.error(tx("Messages can be unsent for 3 minutes. You can still delete it for yourself."));
    if (!window.confirm(tx("Unsend this message for everyone? It disappears for both of you. A copy is kept privately for safety and dispute reviews."))) return;
    const { error } = await (supabase.rpc as any)("dm_unsend", { _id: m.id });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, content: "", attachment: null, deleted_at: new Date().toISOString() } : x)));
    setMenuId(null);
  }

  function onAction(m: Msg, a: MessageAction) {
    setMenuId(null);
    if (a === "reply") { setReplyTo(m); setEditing(null); inputRef.current?.focus(); }
    else if (a === "copy") void copyText(m.content);
    else if (a === "edit") { setEditing(m); setInput(m.content); setReplyTo(null); inputRef.current?.focus(); }
    else if (a === "forward") setForwardText(m.content);
    // The menu hands focus back to its button as it closes; the small information popover opens just after.
    else if (a === "info") setTimeout(() => setInfoId(m.id), 180);
    else if (a === "delete_for_me") void hideForMe(hide, m.id);
    else if (a === "unsend") void unsend(m);
    else if (a === "report") setReportId(m.id);
  }

  async function react(m: Msg, emoji: string) {
    if (!user) return;
    const mine = reactions.some((r) => r.message_id === m.id && r.user_id === user.id && r.emoji === emoji);
    setMenuId(null);
    if (mine) {
      setReactions((prev) => prev.filter((r) => !(r.message_id === m.id && r.user_id === user.id && r.emoji === emoji)));
      await db.from("message_reactions").delete().eq("scope", "dm").eq("message_id", m.id).eq("user_id", user.id).eq("emoji", emoji);
      return;
    }
    const { error } = await db.from("message_reactions").insert({ scope: "dm", message_id: m.id, user_id: user.id, emoji });
    if (error) return toast.error(isMissingSchema(error) ? NOT_READY_MSG : "You can't react to this message");
    setReactions((prev) => [...prev, { message_id: m.id, user_id: user.id, emoji }]);
    if (m.sender_id !== user.id) void notifyReact({ data: { scope: "dm", messageId: m.id, emoji } }).catch(() => {});
  }

  async function saveSettings(patch: Partial<{ muted: boolean; theme: string | null }>) {
    if (!user) return;
    const next = { ...settings, ...patch }; setSettings(next);
    const { error } = await db.from("dm_conversation_settings").upsert({ user_id: user.id, other_id: userId, muted: next.muted, theme: next.theme, updated_at: new Date().toISOString() }, { onConflict: "user_id,other_id" });
    if (error) { setSettings(settings); toast.error(isMissingSchema(error) ? NOT_READY_MSG : error.message); }
    else if (patch.muted !== undefined) toast.success(patch.muted ? "Conversation muted — no alerts from this person" : "Conversation unmuted");
  }

  async function toggleBlock() {
    if (!user) return;
    if (blockedByMe) {
      const { error } = await db.from("user_blocks").delete().eq("blocker_id", user.id).eq("blocked_id", userId);
      if (error) return toast.error(error.message);
      setBlockedByMe(false); toast.success("Unblocked");
    } else {
      if (!window.confirm(`Block @${other?.username || "this person"}? They won't be able to message, reply to or mention you.`)) return;
      const { error } = await db.from("user_blocks").insert({ blocker_id: user.id, blocked_id: userId });
      if (error) return toast.error(/staff|admins/i.test(error.message ?? "") ? "Staff members cannot be blocked" : error.message);
      setBlockedByMe(true); toast.success("Blocked");
    }
  }

  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const reactionsFor = useMemo(() => {
    const map = new Map<string, Map<string, { count: number; mine: boolean }>>();
    for (const r of reactions) {
      const per = map.get(r.message_id) ?? new Map(); const cur = per.get(r.emoji) ?? { count: 0, mine: false };
      per.set(r.emoji, { count: cur.count + 1, mine: cur.mine || r.user_id === user?.id }); map.set(r.message_id, per);
    }
    return map;
  }, [reactions, user?.id]);

  const searching = searchOpen && !!(q.trim() || from || to || typeFilter !== "all");
  const shown = useMemo(() => {
    if (!searching) return messages;
    const needle = q.trim().toLowerCase();
    const start = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
    const end = to ? new Date(`${to}T23:59:59`).getTime() : Infinity;
    return messages.filter((m) => {
      if (m.deleted_at) return false;
      const t = new Date(m.created_at).getTime();
      if (t < start || t > end) return false;
      if (needle && !`${m.content} ${m.attachment?.name ?? ""}`.toLowerCase().includes(needle)) return false;
      if (typeFilter === "all") return true;
      if (typeFilter === "voice") return m.kind === "voice";
      if (typeFilter === "link") return outsideLinks(m.content).length > 0 || /pullbidlive\.com/i.test(m.content);
      return m.kind === "attachment" && attachmentKindOf(String(m.attachment?.mime ?? "")) === typeFilter;
    });
  }, [messages, searching, q, from, to, typeFilter]);

  // Messages this member deleted for themself stay hidden on every device; nobody else's copy changes.
  const visible = useMemo(() => shown.filter((m) => !hidden.has(m.id)), [shown, hidden]);
  const now = useMessageClock(useMemo(() => messages.filter((m) => m.sender_id === user?.id && !m.deleted_at).slice(-20).map((m) => m.created_at), [messages, user?.id]));
  const status = signal === "typing" ? "typing…" : signal === "recording" ? "recording a voice message…" : lastActiveLabel(presence);

  if (!user) return <AppShell><div className="flex min-h-[50dvh] items-center justify-center bg-background text-sm text-muted-foreground">Sign in to chat</div></AppShell>;

  return (
    <AppShell>
    <div className={`mx-auto flex w-full max-w-md flex-col lg:max-w-3xl ${theme.background}`} style={{ height: "calc(100dvh - var(--app-header-h, 0px) - 5rem)" }}>
      <header className="flex flex-col gap-2 border-b border-border bg-background px-3 py-2">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
          <Link to="/messages" className="rounded-full p-1" aria-label="Back to messages"><ArrowLeft className="h-5 w-5" /></Link>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">@{other?.username || "user"}{settings.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label="Muted" />}</p>
            {status && <p className={`truncate text-[11px] ${signal !== "idle" ? "text-primary" : presence?.online ? "text-emerald-500" : "text-muted-foreground"}`}>{status}</p>}
          </div>
          <div className="flex shrink-0 items-center">
            {other?.username && <CallButtons target={{ peer: { id: userId, username: other.username } }} disabled={!canSend} />}
            <button onClick={() => setSearchOpen((v) => !v)} aria-label="Search this conversation" className={`rounded-full p-2 ${searchOpen ? "bg-muted text-foreground" : "text-muted-foreground"}`}><Search className="h-4 w-4" /></button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button aria-label="Conversation options" className="rounded-full p-2 text-muted-foreground"><MoreVertical className="h-4 w-4" /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => saveSettings({ muted: !settings.muted })}><BellOff className="mr-2 h-4 w-4" />{settings.muted ? "Unmute conversation" : "Mute conversation"}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="flex items-center gap-2 text-xs"><Palette className="h-3.5 w-3.5" /> Background</DropdownMenuLabel>
                <div className="grid grid-cols-3 gap-1 px-2 pb-2">
                  {(Object.keys(CONVERSATION_THEMES) as ThemeKey[]).map((k) => (
                    <button key={k} onClick={() => saveSettings({ theme: k === "default" ? null : k })} aria-label={`${CONVERSATION_THEMES[k].label} background`}
                      className={`rounded-lg p-1 text-[10px] ring-1 ${(settings.theme ?? "default") === k ? "ring-primary" : "ring-border"}`}>
                      <span className={`mb-1 block h-6 rounded ${CONVERSATION_THEMES[k].background} ring-1 ring-border`} />{CONVERSATION_THEMES[k].label}
                    </button>
                  ))}
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link to="/settings" search={{ section: "notifications" }}><Check className="mr-2 h-4 w-4" />Read receipts &amp; status privacy</Link></DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleBlock} className="text-rose-500">{blockedByMe ? <Undo2 className="mr-2 h-4 w-4" /> : <UserX className="mr-2 h-4 w-4" />}{blockedByMe ? "Unblock" : "Block"} @{other?.username || "user"}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {other?.id && <ReportDialog targetType="user" targetId={other.id} targetLabel={`@${other.username}`} size="icon" />}
          </div>
        </div>
        {searchOpen && (
          <div className="space-y-2 pb-1">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search words in this conversation" aria-label="Search words" className="w-full rounded-lg bg-input px-3 py-2 text-sm outline-hidden" />
            <div className="grid grid-cols-3 gap-2">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs" />
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs" />
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TypeFilter)} aria-label="Message type" className="min-w-0 rounded-lg bg-input px-2 py-1.5 text-xs">
                <option value="all">All types</option><option value="image">Photos</option><option value="video">Videos</option><option value="document">Documents</option><option value="voice">Voice</option><option value="link">Links</option>
              </select>
            </div>
            {searching && <p className="text-[11px] text-muted-foreground">{shown.length} result{shown.length === 1 ? "" : "s"}</p>}
          </div>
        )}
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3" style={{ WebkitOverflowScrolling: "touch" }}>
        {visible.length === 0 && <p className="py-12 text-center text-xs text-muted-foreground">{searching ? "No messages match" : "Say hi 👋"}</p>}
        {visible.map((m, i) => {
          const mine = m.sender_id === user.id;
          const parent = m.reply_to_id ? byId.get(m.reply_to_id) : null;
          const plain = !m.kind || m.kind === "text" || m.kind === "emoji";
          const emojiOnly = !m.deleted_at && (m.kind === "emoji" || (!m.kind || m.kind === "text") && isEmojiOnly(m.content));
          const notice = !mine ? safetyNotice(m.safety_flag ?? (outsideLinks(m.content).length ? "link" : null)) : null;
          const rx = reactionsFor.get(m.id);
          const linked = m.context_type && m.context_id ? parseContext(`${m.context_type}:${m.context_id}`) : null;
          const actions = messageActions({ created_at: m.created_at, deleted_at: m.deleted_at ?? null, kind: m.kind ?? null, _optimistic: !!m._optimistic, own: mine, text: plain && !m.deleted_at ? m.content : "", canReply: canSend }, now);
          return (
            <Fragment key={m.id}>
              {!searching && startsNewDay(m.created_at, visible[i - 1]?.created_at) && <DaySeparator iso={m.created_at} />}
              <div data-message-id={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                {linked && <div className="mb-1 w-full max-w-[85%]"><ContextCard context={linked} /></div>}
                {!m.deleted_at && (!m.kind || m.kind === "text") && parseSharedPostLink(m.content, typeof window === "undefined" ? null : window.location.host) && <div className="mb-1 w-full max-w-[85%]"><MessagePostCard content={m.content} /></div>}
                <div className={`flex w-full items-end gap-0.5 ${mine ? "flex-row-reverse" : ""}`}>
                  {m.deleted_at ? (
                    <div tabIndex={0} {...press(m.id)} data-testid="unsent-message" className="max-w-[75%] rounded-2xl border border-dashed border-border px-3 py-1.5 text-xs italic text-muted-foreground">{tx("This message was unsent")}</div>
                  ) : (
                    <div tabIndex={0} {...press(m.id)} data-testid="message-bubble"
                      className={`min-w-0 max-w-[80%] select-text text-left [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring ${emojiOnly ? "text-4xl leading-tight" : `rounded-2xl px-3 py-1.5 text-sm ${mine ? theme.mine : theme.theirs}`} ${m._optimistic ? "opacity-60" : ""}`}>
                      {parent && <span className="mb-1 block truncate border-l-2 border-current/40 pl-2 text-[11px] opacity-75">{parent.deleted_at ? tx("This message was unsent") : parent.content}</span>}
                      {(m.kind === "attachment" || m.kind === "voice") && m.attachment ? <MessageAttachment message={m} /> : !m.deleted_at && callIdFromMessage(m.content) ? <ChatCallCard streamId={callIdFromMessage(m.content)!} senderName={(m.sender_id === user.id ? profile?.username : other?.username) || "member"} /> : gifIdFromMessage(m.content) ? <GifMessage content={m.content} /> : <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.content}</span>}
                      <MessageMeta sent={m.created_at} edited={m.edited_at} receipt={mine ? receiptState(m) : null} delivered={mine ? m.delivered_at : null} read={mine && m.read ? m.read_at : null}
                        open={infoId === m.id} onOpenChange={(v) => setInfoId(v ? m.id : null)} />
                    </div>
                  )}
                  <MessageMenu open={menuId === m.id} onOpenChange={(v) => setMenuId(v ? m.id : null)} actions={actions} own={mine} onReact={(e) => void react(m, e)} onAction={(a) => onAction(m, a)}
                    extraReaction={<EmojiPicker onPick={(e) => void react(m, e)} label="More reactions" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" />} />
                </div>
                {notice && <p className="mt-1 flex max-w-[80%] items-start gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] text-amber-600 dark:text-amber-400"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{notice}</p>}
                {rx && rx.size > 0 && (
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {[...rx.entries()].map(([emoji, v]) => (
                      <button key={emoji} onClick={() => react(m, emoji)} aria-label={`${emoji} ${v.count}`} className={`rounded-full px-1.5 py-0.5 text-xs ring-1 ${v.mine ? "bg-primary/20 ring-primary" : "bg-card ring-border"}`}>{emoji}{v.count > 1 ? ` ${v.count}` : ""}</button>
                    ))}
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}
        <div ref={endRef} />
      </div>

      {waiting && <p role="status" className="border-t border-border bg-card px-3 py-1.5 text-center text-[11px] text-muted-foreground">Sent as a message request. @{other?.username || "They"} will see it under Requests until they accept.</p>}
      {accepted === false ? (
        <div className="flex items-center gap-2 border-t border-border bg-card p-3 text-xs text-muted-foreground" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <Lock className="h-4 w-4" /> Message request required. Go to Messages → search to send a request.
        </div>
      ) : blockedByMe ? (
        <div className="flex items-center justify-between gap-2 border-t border-border bg-card p-3 text-xs text-muted-foreground max-sm:pr-16" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <span className="flex items-center gap-2"><UserX className="h-4 w-4" /> You blocked this person.</span>
          <button onClick={toggleBlock} className="font-bold text-primary">Unblock</button>
        </div>
      ) : (
        <div className="border-t border-border bg-card p-2" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
          {(replyTo || editing || context) && (
            <div className="mb-2 space-y-1">
              {context && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1"><ContextCard context={context} compact /><button onClick={() => setContext(null)} aria-label="Remove link to this item" className="rounded-full p-1 text-muted-foreground"><X className="h-4 w-4" /></button></div>}
              {(replyTo || editing) && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-lg bg-muted px-2 py-1 text-xs">
                  <span className="truncate">{editing ? "Editing: " : "Replying to: "}<span className="text-muted-foreground">{(editing ?? replyTo)!.content}</span></span>
                  <button onClick={() => { if (editing) setInput(""); setReplyTo(null); setEditing(null); }} aria-label="Cancel" className="rounded-full p-1 text-muted-foreground"><X className="h-3.5 w-3.5" /></button>
                </div>
              )}
            </div>
          )}
          {pasted && <PastedPhoto file={pasted} busy={sending} onSend={() => { const f = pasted; setPasted(null); void sendFile(f); }} onCancel={() => setPasted(null)} />}
          <form onSubmit={send} className="flex items-center gap-1 max-sm:pr-14">
            <input ref={fileRef} type="file" accept={ATTACHMENT_ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void sendFile(f); }} />
            {!editing && <button type="button" onClick={() => fileRef.current?.click()} disabled={sending} aria-label="Attach photo, video or document" className="rounded-full p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><Paperclip className="h-4 w-4" /></button>}
            {!editing && <StickerPicker disabled={sending} onSend={(s) => { if (!canSend) return void toast.error("You can't message this person right now"); setSending(true); void deliver({ content: s, kind: "emoji" }).finally(() => setSending(false)); }} />}
            {!editing && <GifPicker disabled={sending} onSend={(id) => { if (!canSend) return void toast.error("You can't message this person right now"); setSending(true); void deliver({ content: gifMessage(id), kind: "text" }).finally(() => setSending(false)); }} />}
            <EmojiPicker onPick={(e) => setInput((v) => v + e)} />
            {!recBusy && (
              <input ref={inputRef} value={input} onChange={(e) => { setInput(e.target.value); sendSignal(e.target.value ? "typing" : "idle"); }} onBlur={() => sendSignal("idle")}
                onPaste={(e) => { const f = editing ? null : pastedImage(e); if (f) { e.preventDefault(); setPasted(f); } }}
                placeholder="Message..." aria-label="Message" enterKeyHint="send" autoComplete="off" autoCorrect="on" className="min-w-0 flex-1 rounded-full bg-input px-4 py-2 text-base outline-hidden sm:text-sm" />
            )}
            {input.trim() || editing ? (
              <button type="submit" disabled={sending || !input.trim()} className="shrink-0 rounded-full bg-primary p-2.5 text-primary-foreground disabled:opacity-50" aria-label={editing ? "Save edit" : "Send message"}>{editing ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}</button>
            ) : (
              <VoiceRecorder disabled={sending} onSend={sendVoice} onBusyChange={setRecBusy} onRecordingChange={(r) => sendSignal(r ? "recording" : "idle")} />
            )}
          </form>
        </div>
      )}
    </div>
    <ForwardDialog userId={user.id} username={profile?.username} text={forwardText} onClose={() => setForwardText(null)} />
    <ReportDialog targetType="message" targetId={reportId} messageScope="dm" targetLabel={`@${other?.username || "user"} (private message)`} open={!!reportId} onOpenChange={(v) => { if (!v) setReportId(null); }} />
    </AppShell>
  );
}
