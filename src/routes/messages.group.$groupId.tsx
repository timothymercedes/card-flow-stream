import { groupSharedListing } from "@/lib/groupSharedLink";
import { MessagePostCard } from "@/components/PostShare";
import { ContextCard } from "@/components/messaging/ContextCard";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, BellOff, Info, Pin, Search, Send, Users, X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { EmojiPicker, insertAtCursor } from "@/components/EmojiPicker";
import { ReportDialog } from "@/components/ReportDialog";
import { GROUPS_OFF_TEXT, groupOutcome, PeoplePicker } from "@/components/messaging/GroupInbox";
import { groupDb } from "@/hooks/useGroupChat";
import { MessageAttachment, VoiceRecorder, uploadMessageFile } from "@/components/messaging/media";
import { ATTACHMENT_ACCEPT, attachmentProblem } from "@/lib/messaging";
import { groupMediaAvailable, groupMediaFolder, sendGroupMedia, type GroupAttachment } from "@/lib/groupChat";
import { Paperclip } from "lucide-react";
import { GroupMessageSearch } from "@/components/messaging/GroupMessageSearch";
import { GroupAvatar, GroupPictureEditor } from "@/components/messaging/GroupAvatar";
import { StickerPicker } from "@/components/messaging/StickerPicker";
import { GifMessage, GifPicker } from "@/components/messaging/GifPicker";
import { ChatCallButton, ChatCallCard } from "@/components/messaging/ChatCall";
import { callIdFromMessage } from "@/lib/chatCall";
import { gifIdFromMessage, gifMessage } from "@/lib/gifs";
import { isEmojiOnly } from "@/lib/messaging";
import { useRealtimeChannel } from "@/lib/realtime";
import { notifyGroupMessageFn } from "@/lib/commNotify.functions";
import { canEditOwn, groupReceipt, messageActions, startsNewDay, type MessageAction } from "@/lib/messageRules";
import { DaySeparator, ForwardDialog, MessageMenu, MessageMeta, copyText, hideForMe, pastedImage, useHiddenMessages, useMessageClock, usePressMenu } from "@/components/messaging/MessageParts";
import {
  answerGroupInvite, canChangeRoles, canEditGroup, canInvite, canPin, canRemoveMember, deleteGroupMessage, editGroupMessage,
  groupNameProblem, groupReasonText, inviteToGroup, leaveGroup, loadGroup, loadGroupMemberLimit, loadGroupMembers, loadGroupMessages, loadGroupReactions, loadGroupReceipts,
  loadPinnedGroupMessages, markGroupRead, mentionParts, pinGroupMessage, reactToGroupMessage, removeGroupMember, sendGroupMessage, setGroupPrefs, setGroupRole,
  transferGroup, updateGroup, GROUP_DESCRIPTION_MAX, GROUP_MESSAGE_MAX, GROUP_NAME_MAX,
  type GroupInfo, type GroupMember, type GroupMessage, type GroupReaction, type GroupReceiptRow, type GroupRole,
} from "@/lib/groupChat";
import { tx } from "@/lib/phase2Text";

export const Route = createFileRoute("/messages/group/$groupId")({
  component: GroupChat,
  head: () => ({ meta: [{ title: "Group chat — PullBid Live" }, { name: "description", content: "Private group conversations, messages and shared items on PullBid Live." }, { property: "og:title", content: "Group chat — PullBid Live" }, { property: "og:description", content: "Connect with your invited PullBid Live group." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

type Person = { id: string; username: string; avatar_url?: string | null };
type Confirm = { title: string; body: string; action: string; run: () => Promise<void> };
const ROLE_LABEL: Record<GroupRole, string> = { owner: "Owner", admin: "Administrator", member: "Member" };

function GroupChat() {
  const { groupId } = Route.useParams();
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const notifyGroup = useServerFn(notifyGroupMessageFn);
  const me = user?.id;
  const [state, setState] = useState<"loading" | "ok" | "gone" | "unavailable" | "error">("loading");
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [pinned, setPinned] = useState<GroupMessage[]>([]);
  const [reactions, setReactions] = useState<GroupReaction[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [prefs, setPrefs] = useState({ muted: false, archived: false });
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [editing, setEditing] = useState<GroupMessage | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [forwardText, setForwardText] = useState<string | null>(null);
  const [report, setReport] = useState<GroupMessage | null>(null);
  const [receipts, setReceipts] = useState<GroupReceiptRow[] | null>(null);
  const { hidden, hide } = useHiddenMessages(user?.id, "group");
  const press = usePressMenu(setMenuId);
  const [sending, setSending] = useState(false);
  // File controls appear only after a read proved the approved file step is on; otherwise the chat stays text-only.
  const [mediaReady, setMediaReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const run = useRef(0);

  const mine = members.find((m) => m.user_id === me);
  const role = mine?.status === "active" ? mine.role : null;
  const invited = mine?.status === "invited";

  const loadPeople = useCallback(async (ids: string[]) => {
    const version = run.current;
    const missing = [...new Set(ids)].filter(Boolean);
    if (!missing.length) return;
    const { data } = await (supabase.rpc as unknown as (fn: string, args: object) => PromiseLike<{ data: Person[] | null }>)("public_profiles_by_ids", { _ids: missing });
    if (version === run.current && data?.length) setPeople((prev) => ({ ...prev, ...Object.fromEntries(data.map((p) => [p.id, p])) }));
  }, []);

  const loadMembers = useCallback(async () => {
    const version = run.current;
    const r = await loadGroupMembers(groupDb, groupId);
    if (version !== run.current) return r.status;
    if (r.status === "ok") { setMembers(r.value ?? []); void loadPeople((r.value ?? []).map((m) => m.user_id)); }
    return r.status;
  }, [groupId, loadPeople]);
  const loadThread = useCallback(async () => {
    const version = run.current;
    const [m, rx, pins, marks] = await Promise.all([loadGroupMessages(groupDb, groupId), loadGroupReactions(groupDb, groupId), loadPinnedGroupMessages(groupDb, groupId), loadGroupReceipts(groupDb, groupId)]);
    if (version !== run.current) return false;
    setMediaReady(groupMediaAvailable() === true);
    if (m.status !== "ok") { setMessages([]); setPinned([]); setReactions([]); setReceipts(null); setState(m.status === "unavailable" ? "unavailable" : m.status === "error" ? "error" : "gone"); return false; }
    // Delivery and read marks are shown only from recorded events; while that record is not available no mark is drawn.
    setReceipts(marks.status === "ok" ? marks.value ?? [] : null);
    if (m.status === "ok") { setMessages((prev) => { const older = prev.filter((p) => (m.value[0] ? p.created_at < m.value[0].created_at : false)); return [...older, ...m.value]; }); setHasOlder((h) => h || m.value.length === 60); }
    if (rx.status === "ok") setReactions(rx.value ?? []);
    if (pins.status === "ok") setPinned(pins.value ?? []);
    return true;
  }, [groupId]);
  const loadAll = useCallback(async () => {
    if (!me) return;
    const mineRun = ++run.current;
    const g = await loadGroup(groupDb, groupId).catch(() => null);
    if (mineRun !== run.current) return;
    if (!g || g.status === "error") return setState("error");
    if (g.status === "unavailable") return setState("unavailable");
    if (g.status !== "ok" || !g.value || g.value.closed_at) return setState("gone");
    setInfo(g.value);
    const membership = await loadMembers();
    if (mineRun !== run.current) return;
    if (membership !== "ok") { setState("gone"); return; }
    const loaded = await loadThread();
    if (mineRun !== run.current) return;
    if (!loaded) return;
    void loadGroupMemberLimit(groupDb).then((r) => { if (r.status === "ok") setLimit(r.value); });
    if (mineRun === run.current) setState("ok");
  }, [me, groupId, loadMembers, loadThread]);

  useEffect(() => {
    setState("loading"); setMessages([]); setMembers([]); setPeople({}); setPinned([]); setReactions([]); setReceipts(null); setHasOlder(false); setInfo(null); setReplyTo(null); setEditing(null); setText(""); setSearchOpen(false); setInfoOpen(false); setMenuId(null); setInfoId(null); setPrefs({ muted: false, archived: false });
    void loadAll();
    return () => { ++run.current; };
  }, [loadAll]);
  // The member's own mute and archive choices come with their inbox row.
  useEffect(() => {
    if (state !== "ok" || !role) return;
    void groupDb.rpc("chat_group_inbox").then(({ data }) => {
      const row = ((data as { group_id: string; muted: boolean; archived: boolean }[] | null) ?? []).find((r) => r.group_id === groupId);
      if (row) setPrefs({ muted: row.muted, archived: row.archived });
    });
    void markGroupRead(groupDb, groupId);
    // Reading the group clears its own message alerts (mentions); general notifications are never touched here.
    if (me) void supabase.from("notifications").update({ read: true }).eq("user_id", me).eq("read", false).eq("link", `/messages/group/${groupId}`).then(() => {});
  }, [state, role, groupId, me]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soon = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => { timer.current = null; void loadThread().then(() => { if (document.visibilityState === "visible") void markGroupRead(groupDb, groupId); }); }, 250);
  }, [loadThread, groupId]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (!me) return;
    const refresh = () => { if (document.visibilityState === "visible") void loadAll(); };
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [me, loadAll]);
  useRealtimeChannel({ name: `group-${groupId}-${me ?? "anon"}`, enabled: !!me && state === "ok" }, (ch) => ch
    .on("postgres_changes" as never, { event: "*", schema: "public", table: "chat_group_messages", filter: `group_id=eq.${groupId}` } as never, soon));
  useRealtimeChannel({ name: `group-members-${groupId}-${me ?? "anon"}`, enabled: !!me && state === "ok" }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "chat_group_members", filter: `group_id=eq.${groupId}` } as never, () => {
      void loadGroupReceipts(groupDb, groupId).then((r) => { if (r.status === "ok") setReceipts(r.value ?? []); });
      void loadMembers().then(() => loadGroup(groupDb, groupId)).then((g) => { if (g.status === "ok") { if (!g.value || g.value.closed_at) setState("gone"); else setInfo(g.value); } });
    }));

  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [lastId, state]);

  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const reactionsFor = useMemo(() => {
    const map = new Map<string, Map<string, { count: number; mine: boolean }>>();
    for (const r of reactions) {
      const per = map.get(r.message_id) ?? new Map<string, { count: number; mine: boolean }>();
      const cur = per.get(r.emoji) ?? { count: 0, mine: false };
      per.set(r.emoji, { count: cur.count + 1, mine: cur.mine || r.user_id === me });
      map.set(r.message_id, per);
    }
    return map;
  }, [reactions, me]);
  const active = members.filter((m) => m.status === "active");
  // Messages this member deleted for themself stay hidden on every device; nobody else's copy changes.
  const visible = useMemo(() => messages.filter((m) => !hidden.has(m.id)), [messages, hidden]);
  const now = useMessageClock(useMemo(() => messages.filter((m) => m.sender_id === me && !m.deleted_at && m.kind !== "system").slice(-20).map((m) => m.created_at), [messages, me]));
  const mentionQuery = /(?:^|\s)@([A-Za-z0-9_.]{0,30})$/.exec(text)?.[1];
  const suggestions = mentionQuery === undefined ? [] : active.map((m) => people[m.user_id]).filter((p): p is Person => !!p && p.id !== me && p.username.toLowerCase().startsWith(mentionQuery.toLowerCase())).slice(0, 5);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > GROUP_MESSAGE_MAX) return toast.error(tx("A message has up to {{label}} characters", { label: GROUP_MESSAGE_MAX }));
    if (editing && !canEditOwn(editing)) { setEditing(null); setText(""); return void toast.error(tx("Messages can be edited for 3 minutes")); }
    setSending(true);
    const r = editing ? await editGroupMessage(groupDb, editing.id, body) : await sendGroupMessage(groupDb, groupId, body, replyTo?.id ?? null);
    setSending(false);
    if (!groupOutcome(r)) return;
    const sentId = !editing && r.status === "ok" ? (r.value as { id?: string }).id : undefined;
    if (sentId) void notifyGroup({ data: { messageId: sentId } }).catch(() => {});
    setText(""); setReplyTo(null); setEditing(null);
    await loadThread();
  }
  /** The call message is posted like any other message, so the group's own rules decide whether it is allowed. */
  async function postCall(content: string) {
    const r = await sendGroupMessage(groupDb, groupId, content);
    if (!groupOutcome(r)) return false;
    const sentId = r.status === "ok" ? (r.value as { id?: string }).id : undefined;
    if (sentId) void notifyGroup({ data: { messageId: sentId } }).catch(() => {});
    await loadThread();
    return true;
  }
  /** A sticker goes out at once as its own message; whatever is being typed stays in the box. */
  async function sendSticker(sticker: string) {
    if (sending || editing) return;
    setSending(true);
    const r = await sendGroupMessage(groupDb, groupId, sticker, replyTo?.id ?? null);
    setSending(false);
    if (!groupOutcome(r)) return;
    const sentId = r.status === "ok" ? (r.value as { id?: string }).id : undefined;
    if (sentId) void notifyGroup({ data: { messageId: sentId } }).catch(() => {});
    setReplyTo(null);
    await loadThread();
  }
  /** Uploads into the member's own private folder, then posts it; the database rechecks everything. */
  async function sendMedia(blob: Blob, mime: string, extra: Pick<GroupAttachment, "name" | "duration">) {
    if (!me || sending || !mediaReady) return;
    setSending(true);
    try {
      const path = await uploadMessageFile(groupMediaFolder(me, groupId), blob, mime);
      const r = await sendGroupMedia(groupDb, groupId, { path, mime, size: blob.size, ...extra }, replyTo?.id ?? null);
      if (!groupOutcome(r)) return;
      const sentId = r.status === "ok" ? (r.value as { id?: string }).id : undefined;
      if (sentId) void notifyGroup({ data: { messageId: sentId } }).catch(() => {});
      setReplyTo(null);
      await loadThread();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tx("The file could not be sent. Please try again."));
    } finally { setSending(false); }
  }
  async function sendFile(file: File) {
    const problem = attachmentProblem(file);
    if (problem) return void toast.error(problem);
    await sendMedia(file, file.type, { name: file.name.slice(0, 120) });
  }
  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    const r = await loadGroupMessages(groupDb, groupId, first.created_at);
    if (r.status !== "ok") return;
    setHasOlder(r.value.length === 60);
    setMessages((prev) => [...r.value, ...prev]);
  }
  async function act(r: ReturnType<typeof pinGroupMessage>, done?: string) { if (groupOutcome(await r, done)) { setMenuId(null); await loadThread(); } }
  function onAction(m: GroupMessage, a: MessageAction) {
    setMenuId(null);
    const own = m.sender_id === me;
    if (a === "reply") { setReplyTo(m); setEditing(null); box.current?.focus(); }
    else if (a === "copy") void copyText(m.content);
    else if (a === "edit") { setEditing(m); setReplyTo(null); setText(m.content); box.current?.focus(); }
    else if (a === "forward") setForwardText(m.content);
    else if (a === "pin") void act(pinGroupMessage(groupDb, m.id, !m.pinned_at), m.pinned_at ? "Unpinned" : "Pinned");
    // The menu hands focus back to its button as it closes; the small information popover opens just after.
    else if (a === "info") setTimeout(() => setInfoId(m.id), 180);
    else if (a === "delete_for_me") void hideForMe(hide, m.id);
    else if (a === "unsend" || a === "remove") void act(deleteGroupMessage(groupDb, m.id), own ? "Message unsent for everyone" : "Message removed");
    else if (a === "report") setReport(m);
  }
  async function memberAct(r: ReturnType<typeof removeGroupMember>, done: string) { if (groupOutcome(await r, done)) await loadMembers(); }
  const nameOf = (id: string) => people[id]?.username ?? "member";

  if (!user) return (
    <AppShell><div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
      <h1 className="text-xl font-bold">{tx("Group chat")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{tx("Sign in to open your group chats.")}</p>
      <Link to="/auth" search={{ returnTo: `/messages/group/${groupId}` }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">{tx("Sign In")}</Link>
    </div></AppShell>
  );
  if (state === "loading") return <AppShell><div aria-busy="true" className="mx-auto w-full max-w-3xl space-y-2 px-4 py-6">{[0, 1, 2, 3].map((i) => <div key={i} className="pb-panel h-14 animate-pulse" />)}</div></AppShell>;
  if (state !== "ok" || !info) return (
    <AppShell><div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
      <Users className="mx-auto mb-2 h-6 w-6 text-gold" aria-hidden="true" />
      <h1 className="text-lg font-bold">{state === "error" ? tx("Groups could not be loaded.") : state === "unavailable" ? tx("Group chats") : tx("This group isn't available")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{state === "error" ? tx("Please try again.") : state === "unavailable" ? tx(GROUPS_OFF_TEXT) : tx("It may have been closed, or you are no longer a member.")}</p>
      {state === "error" && <Button variant="outline" className="mt-4" onClick={() => void loadAll()}>{tx("Retry")}</Button>}
      <Button asChild variant="outline" className="mt-5"><Link to="/messages" search={{ tab: "groups" }}>{tx("Back to Messages")}</Link></Button>
    </div></AppShell>
  );

  return (
    <AppShell>
      <div className="mx-auto flex h-[calc(100dvh-var(--app-header-h,0px)-4.5rem)] w-full max-w-3xl flex-col px-3 pb-2 pt-3 lg:h-[calc(100dvh-var(--app-header-h,0px)-1rem)]">
        <header className="pb-panel grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 p-2.5">
          <Link to="/messages" search={{ tab: "groups" }} aria-label={tx("Back to Messages")} className="rounded-full p-2 hover:bg-muted"><ArrowLeft className="h-4 w-4" /></Link>
          <button onClick={() => setInfoOpen(true)} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-left">
            <GroupAvatar groupId={groupId} picturePath={info.picture_path} name={info.name} size="sm" />
            <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-gold">{info.name}{prefs.muted && <BellOff className="ml-1 inline h-3 w-3 text-muted-foreground" aria-label={tx("Muted")} />}</span>
            <span className="block truncate text-xs text-muted-foreground">{tx("{{label}} members", { label: active.length })}{info.description ? ` · ${info.description}` : ""}</span>
            </span>
          </button>
          <div className="flex items-center gap-1">
            {role && !invited && <ChatCallButton group name={info.name} people={active.filter((m) => m.user_id !== me && people[m.user_id]).map((m) => ({ id: m.user_id, username: people[m.user_id]!.username }))} onPost={postCall} />}
            {role && <Button size="icon" variant="ghost" title={tx("Search group messages")} aria-label={tx("Search group messages")} onClick={() => setSearchOpen(true)}><Search className="h-4 w-4" /></Button>}
            <Button size="icon" variant="ghost" onClick={() => setInfoOpen(true)} aria-label={tx("Group details")}><Info className="h-4 w-4" /></Button>
          </div>
        </header>

        {invited ? (
          <div className="pb-panel mt-3 p-6 text-center">
            <p className="text-sm font-semibold">{tx("You're invited to join {{label}}", { label: info.name })}</p>
            <p className="mt-1 text-xs text-muted-foreground">{tx("Messages appear once you join.")}</p>
            <div className="mt-4 flex justify-center gap-2">
              <Button onClick={async () => { if (groupOutcome(await answerGroupInvite(groupDb, groupId, true), "You joined the group")) void loadAll(); }}>{tx("Join group")}</Button>
              <Button variant="outline" onClick={async () => { if (groupOutcome(await answerGroupInvite(groupDb, groupId, false), "Invitation declined")) void nav({ to: "/messages", search: { tab: "groups" } }); }}>{tx("Decline")}</Button>
            </div>
          </div>
        ) : (<>
          {pinned.length > 0 && (
            <details className="pb-panel mt-2 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-semibold text-gold"><Pin className="mr-1 inline h-3 w-3" aria-hidden="true" />{tx("Pinned messages ({{label}})", { label: pinned.length })}</summary>
              <ul className="mt-2 space-y-1.5">
                {pinned.map((p) => (
                  <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">@{p.sender_username}</span> {gifIdFromMessage(p.content) ? "GIF" : p.content}</span>
                    {canPin(role) && <button onClick={() => act(pinGroupMessage(groupDb, p.id, false), "Unpinned")} className="text-muted-foreground hover:text-foreground">{tx("Unpin")}</button>}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-1 py-2" aria-live="polite">
            {hasOlder && <div className="text-center"><button onClick={loadOlder} className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-muted-foreground ring-1 ring-border hover:text-foreground">{tx("Show earlier messages")}</button></div>}
            {visible.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{tx("No messages yet. Say hello.")}</p>}
            {visible.map((m, i) => {
              const day = startsNewDay(m.created_at, visible[i - 1]?.created_at) ? <DaySeparator iso={m.created_at} /> : null;
              if (m.kind === "system") return <Fragment key={m.id}>{day}<p className="text-center text-[11px] text-muted-foreground">@{m.sender_username} {m.content}</p></Fragment>;
              const own = m.sender_id === me;
              const parent = m.reply_to_id ? byId.get(m.reply_to_id) : null;
              const rx = reactionsFor.get(m.id);
              const actions = messageActions({ created_at: m.created_at, deleted_at: m.deleted_at, kind: m.kind, own, text: m.deleted_at || m.attachment ? "" : m.content, canPin: canPin(role), canModerate: canPin(role), canReply: !!role }, now);
              const mark = own && receipts ? groupReceipt(m.created_at, receipts) : null;
              const gif = !m.deleted_at && m.kind === "text" && !m.attachment && !!gifIdFromMessage(m.content);
              const big = !gif && !m.deleted_at && m.kind === "text" && !m.attachment && isEmojiOnly(m.content);
              const gone = (x: GroupMessage) => x.deleted_by && x.deleted_by !== x.sender_id ? tx("This message was removed by a group administrator") : tx("This message was unsent");
              return (
                <Fragment key={m.id}>
                  {day}
                  <div data-message-id={m.id} className={`flex flex-col ${own ? "items-end" : "items-start"}`}>
                    {!own && <span className="mb-0.5 px-1 text-[11px] font-semibold text-muted-foreground">@{m.sender_username}</span>}
                    <div className={`flex w-full items-end gap-0.5 ${own ? "flex-row-reverse" : ""}`}>
                      {m.deleted_at ? (
                        <div tabIndex={0} {...press(m.id)} data-testid="unsent-message" className="max-w-[80%] rounded-2xl border border-dashed border-border px-3 py-1.5 text-xs italic text-muted-foreground">{gone(m)}</div>
                      ) : (
                        <div tabIndex={0} {...press(m.id)} data-testid="message-bubble"
                          className={`min-w-0 max-w-[80%] select-text text-left [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring ${big ? "text-5xl leading-tight" : gif ? "text-sm" : `rounded-2xl px-3 py-1.5 text-sm ${own ? "bg-primary text-primary-foreground" : "bg-card ring-1 ring-border"} ${m.mentions.includes(me ?? "") ? "ring-2 ring-gold" : ""}`}`}>
                          {parent && <span className="mb-1 block truncate border-l-2 border-current/40 pl-2 text-[11px] opacity-75">{parent.deleted_at ? gone(parent) : `@${parent.sender_username}: ${gifIdFromMessage(parent.content) ? "GIF" : parent.content}`}</span>}
                          {m.attachment && (m.kind === "attachment" || m.kind === "voice")
                            ? <MessageAttachment message={m} scope="group" />
                            : !m.deleted_at && m.kind === "text" && callIdFromMessage(m.content) ? <ChatCallCard streamId={callIdFromMessage(m.content)!} senderName={nameOf(m.sender_id)} />
                            : gif ? <GifMessage content={m.content} />
                            : <span className="whitespace-pre-wrap">{mentionParts(m.content).map((p, k) => p.mention ? <strong key={k} className={own ? "" : "text-gold"}>{p.text}</strong> : <span key={k}>{p.text}</span>)}</span>}
                          <MessagePostCard content={m.content} />
                          {(() => { const id = groupSharedListing(m.content, typeof window === "undefined" ? null : window.location.host); return id ? <ContextCard context={{ type: "listing", id }} compact /> : null; })()}
                          {m.pinned_at && <Pin className="ml-1 inline h-3 w-3 opacity-70" aria-label={tx("Pinned")} />}
                          <MessageMeta sent={m.created_at} edited={m.edited_at} receipt={mark} open={infoId === m.id} onOpenChange={(v) => setInfoId(v ? m.id : null)}
                            note={mark === "read" ? "Read by all members" : mark === "delivered" ? "Delivered to all members" : null} />
                        </div>
                      )}
                      <MessageMenu open={menuId === m.id} onOpenChange={(v) => setMenuId(v ? m.id : null)} actions={actions} own={own} pinned={!!m.pinned_at}
                        onReact={(e) => void act(reactToGroupMessage(groupDb, m.id, e, !rx?.get(e)?.mine))} onAction={(a) => onAction(m, a)} />
                    </div>
                    {rx && rx.size > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {[...rx.entries()].map(([emoji, v]) => (
                          <button key={emoji} onClick={() => act(reactToGroupMessage(groupDb, m.id, emoji, !v.mine))} aria-label={`${emoji} ${v.count}`} aria-pressed={v.mine}
                            className={`rounded-full px-1.5 py-0.5 text-xs ring-1 ${v.mine ? "bg-gold/20 ring-gold" : "bg-card ring-border"}`}>{emoji}{v.count > 1 ? ` ${v.count}` : ""}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </Fragment>
              );
            })}
            <div ref={bottom} />
          </div>

          <form onSubmit={submit} className="pb-panel relative mt-2 p-2">
            {(replyTo || editing) && (
              <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg bg-muted px-2 py-1 text-xs">
                <span className="truncate">{editing ? tx("Editing your message") : tx("Replying to @{{label}}", { label: replyTo?.sender_username ?? "" })}{replyTo ? `: ${replyTo.content}` : ""}</span>
                <button type="button" onClick={() => { setReplyTo(null); if (editing) setText(""); setEditing(null); }} aria-label={tx("Cancel")} className="rounded-full p-1 hover:bg-background"><XIcon className="h-3 w-3" /></button>
              </div>
            )}
            {suggestions.length > 0 && (
              <ul className="absolute bottom-full left-2 z-10 mb-1 w-56 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
                {suggestions.map((p) => <li key={p.id}><button type="button" onClick={() => { setText(text.replace(/@([A-Za-z0-9_.]{0,30})$/, `@${p.username} `)); box.current?.focus(); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-muted">@{p.username}</button></li>)}
              </ul>
            )}
            {mediaReady && !editing && (
              <div className="mb-1.5 flex min-w-0 items-center gap-1.5" data-testid="group-media-controls">
                <input ref={filePicker} type="file" accept={ATTACHMENT_ACCEPT} className="hidden" aria-hidden="true" tabIndex={-1}
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void sendFile(file); }} />
                {!recording && (
                  <Button type="button" variant="outline" size="sm" disabled={sending} onClick={() => filePicker.current?.click()} className="border-gold/50">
                    <Paperclip className="h-4 w-4" aria-hidden="true" />{sending ? tx("Sending…") : tx("Photo, video or file")}
                  </Button>
                )}
                <VoiceRecorder disabled={sending} onBusyChange={setRecording} onSend={(blob, mime, seconds) => sendMedia(blob, mime, { duration: Math.round(seconds * 10) / 10 })} />
              </div>
            )}
            <div className="grid grid-cols-[auto_auto_auto_minmax(0,1fr)_auto] items-end gap-0.5">
              <StickerPicker disabled={sending || !!editing} onSend={(s) => void sendSticker(s)} />
              <GifPicker disabled={sending || !!editing} onSend={(id) => void sendSticker(gifMessage(id))} />
              <EmojiPicker onPick={(emoji) => { const el = box.current; const next = insertAtCursor(text, emoji, el?.selectionStart ?? null, el?.selectionEnd ?? null, GROUP_MESSAGE_MAX); setText(next.text); requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); }); }} />
              <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={GROUP_MESSAGE_MAX} placeholder={tx("Message the group")} aria-label={tx("Message the group")}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
                onPaste={(e) => { const photo = pastedImage(e); if (!photo) return; e.preventDefault(); if (mediaReady && !editing) void sendFile(photo); else toast.message(tx("Photos can't be sent in group chats yet. Text and links can be pasted.")); }}
                className="max-h-32 min-h-10 w-full min-w-0 resize-none rounded-xl bg-input px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
              <Button type="submit" size="icon" disabled={sending || !text.trim()} aria-label={editing ? tx("Save edit") : tx("Send")}><Send /></Button>
            </div>
          </form>
        </>)}
      </div>

      <Sheet open={searchOpen && !!role} onOpenChange={setSearchOpen}>
        <SheetContent side="right" className="w-[92vw] max-w-lg overflow-y-auto">
          <SheetHeader><SheetTitle>{tx("Search group messages")}</SheetTitle><SheetDescription>{info.name}</SheetDescription></SheetHeader>
          {searchOpen && role && <GroupMessageSearch key={`${groupId}-${me}`} groupId={groupId} hidden={hidden} onReply={message => { setReplyTo(message); setEditing(null); setSearchOpen(false); requestAnimationFrame(() => box.current?.focus()); }} />}
        </SheetContent>
      </Sheet>
      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent side="right" className="w-[92vw] max-w-sm overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>{info.name}</SheetTitle><SheetDescription>{info.description || tx("Private group chat")}</SheetDescription></SheetHeader>
          <div className="space-y-5 px-4">
            {canEditGroup(role) && me
              ? <GroupPictureEditor userId={me} groupId={groupId} picturePath={info.picture_path} name={info.name} onSaved={(path) => { setInfo({ ...info, picture_path: path }); void loadThread(); }} />
              : info.picture_path ? <div className="flex justify-center"><GroupAvatar groupId={groupId} picturePath={info.picture_path} name={info.name} size="lg" /></div> : null}
            {canEditGroup(role) && <EditDetails key={`${info.name}|${info.description}`} info={info} onSaved={(next) => setInfo({ ...info, ...next })} />}
            <section>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-gold">{tx("Members")} · {active.length}{limit ? ` / ${limit}` : ""}</h3>
              <ul className="divide-y divide-border/60 rounded-lg border border-border">
                {members.map((m) => {
                  const self = m.user_id === me;
                  const name = nameOf(m.user_id);
                  return (
                    <li key={m.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
                      <span className="min-w-0">
                        <Link to="/@{$username}" params={{ username: name }} className="block truncate text-sm font-semibold hover:text-gold">@{name}{self ? ` (${tx("you")})` : ""}</Link>
                        <span className="text-[11px] text-muted-foreground">{m.status === "invited" ? tx("Invited") : tx(ROLE_LABEL[m.role])}</span>
                      </span>
                      <span className="flex flex-wrap justify-end gap-1">
                        {m.status === "active" && canChangeRoles(role) && !self && (
                          <>
                            <button onClick={() => memberAct(setGroupRole(groupDb, groupId, m.user_id, m.role === "admin" ? "member" : "admin"), m.role === "admin" ? "Administrator removed" : "Administrator added")} className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold hover:bg-accent">{m.role === "admin" ? tx("Remove admin") : tx("Make admin")}</button>
                            <button onClick={() => setConfirm({ title: tx("Make @{{label}} the owner?", { label: name }), body: tx("They will control the group. You stay as an administrator."), action: tx("Make owner"), run: () => memberAct(transferGroup(groupDb, groupId, m.user_id), "Ownership transferred") })} className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold hover:bg-accent">{tx("Make owner")}</button>
                          </>
                        )}
                        {canRemoveMember(role, m.role, self) && (
                          <button onClick={() => setConfirm({ title: m.status === "invited" ? tx("Withdraw the invitation to @{{label}}?", { label: name }) : tx("Remove @{{label}} from the group?", { label: name }), body: tx("They will no longer see this group or its messages."), action: m.status === "invited" ? tx("Withdraw") : tx("Remove"), run: () => memberAct(removeGroupMember(groupDb, groupId, m.user_id), m.status === "invited" ? "Invitation withdrawn" : "Member removed") })} className="rounded-md bg-destructive/15 px-2 py-1 text-[11px] font-semibold text-destructive hover:bg-destructive/25">{m.status === "invited" ? tx("Withdraw") : tx("Remove")}</button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
            {canInvite(role) && me && <InviteMembers userId={me} groupId={groupId} exclude={members.map((m) => m.user_id)} onDone={loadMembers} />}
            {role && (
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-gold">{tx("Your settings")}</h3>
                {(["muted", "archived"] as const).map((k) => (
                  <label key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                    <span>{k === "muted" ? tx("Mute this group") : tx("Archive this group")}<span className="block text-xs text-muted-foreground">{k === "muted" ? tx("No unread count or mention alerts from it.") : tx("Moves it out of your main list.")}</span></span>
                    <input type="checkbox" className="h-5 w-5 accent-[var(--gold)]" checked={prefs[k]} onChange={async (e) => { const v = e.target.checked; setPrefs((p) => ({ ...p, [k]: v })); if (!groupOutcome(await setGroupPrefs(groupDb, groupId, { [k]: v }))) setPrefs((p) => ({ ...p, [k]: !v })); }} />
                  </label>
                ))}
                <Button variant="outline" className="w-full border-destructive/40 text-destructive hover:bg-destructive/10" onClick={() => setConfirm({
                  title: tx("Leave {{label}}?", { label: info.name }), body: role === "owner" && active.length > 1 ? tx(groupReasonText("transfer_first")) : active.length <= 1 ? tx("You are the last member, so the group will close.") : tx("You will stop receiving its messages."), action: tx("Leave group"),
                  run: async () => { if (groupOutcome(await leaveGroup(groupDb, groupId), "You left the group")) void nav({ to: "/messages", search: { tab: "groups" } }); },
                })}>{tx("Leave group")}</Button>
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ForwardDialog userId={user.id} username={(profile as { username?: string | null } | null)?.username} text={forwardText} onClose={() => setForwardText(null)} />
      <ReportDialog targetType="message" targetId={report?.id ?? null} targetLabel={`Group "${info.name}" · @${report?.sender_username ?? "member"}`} open={!!report} onOpenChange={(v) => { if (!v) setReport(null); }} />

      <AlertDialog open={!!confirm} onOpenChange={(v) => { if (!v) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{confirm?.title}</AlertDialogTitle><AlertDialogDescription>{confirm?.body}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const c = confirm; setConfirm(null); void c?.run(); }}>{confirm?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}

function EditDetails({ info, onSaved }: { info: GroupInfo; onSaved: (next: { name: string; description: string }) => void }) {
  const [name, setName] = useState(info.name);
  const [description, setDescription] = useState(info.description);
  const problem = groupNameProblem(name, description);
  const changed = name.trim() !== info.name || description.trim() !== info.description;
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (problem) return toast.error(problem); if (groupOutcome(await updateGroup(groupDb, info.id, name.trim(), description.trim()), "Group updated")) onSaved({ name: name.trim(), description: description.trim() }); }}>
      <h3 className="text-xs font-bold uppercase tracking-wide text-gold">{tx("Group details")}</h3>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={GROUP_NAME_MAX} aria-label={tx("Group name")} className="w-full min-w-0 rounded-lg bg-input px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={GROUP_DESCRIPTION_MAX} rows={2} aria-label={tx("Description (optional)")} placeholder={tx("Description (optional)")} className="w-full min-w-0 resize-none rounded-lg bg-input px-3 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
      <Button type="submit" size="sm" variant="outline" disabled={!changed || !!problem}>{tx("Save details")}</Button>
    </form>
  );
}

function InviteMembers({ userId, groupId, exclude, onDone }: { userId: string; groupId: string; exclude: string[]; onDone: () => void }) {
  const [chosen, setChosen] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    let sent = 0;
    for (const p of chosen) {
      const r = await inviteToGroup(groupDb, groupId, p.id);
      if (r.status === "ok") sent++;
      else toast.error(`@${p.username}: ${r.status === "unavailable" ? tx(GROUPS_OFF_TEXT) : tx(r.message)}`);
    }
    setBusy(false); setChosen([]);
    if (sent) toast.success(sent === 1 ? tx("Invitation sent") : tx("{{label}} invitations sent", { label: sent }));
    onDone();
  }
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wide text-gold">{tx("Invite members")}</h3>
      <PeoplePicker userId={userId} chosen={chosen} onChange={setChosen} exclude={exclude} />
      <Button size="sm" disabled={busy || chosen.length === 0} onClick={send}>{busy ? tx("Sending…") : tx("Send invitations")}</Button>
    </section>
  );
}
