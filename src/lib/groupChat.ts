// Group Messaging: the rules the screens follow and every read and step the app sends to the database.
// No imports on purpose: the isolated rehearsal (release-candidates/group-messaging) runs this exact file
// against a throwaway database. The database decides every permission; the checks here only choose what
// to show.

export type GroupRole = "owner" | "admin" | "member";
export type GroupStatus = "invited" | "active";
export const GROUP_NAME_MAX = 60;
export const GROUP_DESCRIPTION_MAX = 300;
export const GROUP_MESSAGE_MAX = 2000;
/** Edit and unsend limits, in seconds from the original sent time (owner rule, Dec 9 2026). Same values as messageRules.ts. */
export const GROUP_EDIT_SECONDS = 180;
export const GROUP_UNSEND_SECONDS = 180;
export const GROUP_ADD_CHOICES = ["everyone", "following", "mutual", "nobody"] as const;
export type GroupAddChoice = (typeof GROUP_ADD_CHOICES)[number];
export const GROUP_ADD_LABEL: Record<GroupAddChoice, string> = {
  everyone: "Anyone (I still accept each invitation)",
  following: "Only people I follow",
  mutual: "Only people I follow who follow me back",
  nobody: "Nobody",
};

export type GroupSummary = {
  group_id: string; name: string; description: string; role: GroupRole; status: GroupStatus; muted: boolean; archived: boolean;
  invited_by: string | null; member_count: number; last_message_at: string | null; last_message: string | null; last_sender: string | null; unread: number;
};
export type GroupMember = { group_id: string; user_id: string; role: GroupRole; status: GroupStatus; joined_at: string | null; invited_by: string | null };
export type GroupShare = { type: string; id: string };
export type GroupMessage = {
  id: string; group_id: string; sender_id: string; sender_username: string; kind: "text" | "share" | "system" | "attachment" | "voice"; content: string; share: GroupShare | null; attachment?: GroupAttachment | null;
  reply_to_id: string | null; mentions: string[]; pinned_at: string | null; edited_at: string | null; deleted_at: string | null; deleted_by?: string | null; created_at: string;
};
/** A photo, video, PDF document or voice message stored in the sender's own private folder. */
export type GroupAttachment = { path: string; mime: string; size: number; name?: string; duration?: number };
export type GroupReaction = { message_id: string; user_id: string; emoji: string };
export type GroupInfo = { id: string; name: string; description: string; owner_id: string; closed_at: string | null; picture_path?: string | null };

// ---- Rules the screens use -------------------------------------------------------------------------------

export function groupNameProblem(name: string, description = ""): string | null {
  const n = name.trim();
  if (!n) return "Give the group a name";
  if (n.length > GROUP_NAME_MAX) return `A group name has up to ${GROUP_NAME_MAX} characters`;
  if (description.trim().length > GROUP_DESCRIPTION_MAX) return `A description has up to ${GROUP_DESCRIPTION_MAX} characters`;
  return null;
}
export const canInvite = (role: GroupRole | null | undefined) => role === "owner" || role === "admin";
export const canEditGroup = canInvite;
export const canPin = canInvite;
/** Owner removes anyone but themself; an administrator removes ordinary members only. */
export function canRemoveMember(actor: GroupRole | null | undefined, target: GroupRole, isSelf: boolean): boolean {
  if (isSelf || target === "owner") return false;
  return actor === "owner" || (actor === "admin" && target === "member");
}
export const canChangeRoles = (role: GroupRole | null | undefined) => role === "owner";
export function canEditMessage(m: Pick<GroupMessage, "sender_id" | "kind" | "deleted_at" | "created_at">, me: string, now = Date.now()): boolean {
  return m.sender_id === me && m.kind === "text" && !m.deleted_at && now - new Date(m.created_at).getTime() < GROUP_EDIT_SECONDS * 1000;
}
/** A member unsends their own message within three minutes; owners and administrators remove other members' messages at any time. */
export function canDeleteMessage(m: Pick<GroupMessage, "sender_id" | "kind" | "deleted_at" | "created_at">, me: string, role: GroupRole | null | undefined, now = Date.now()): boolean {
  if (m.kind === "system" || m.deleted_at) return false;
  if (m.sender_id === me) return now - new Date(m.created_at).getTime() < GROUP_UNSEND_SECONDS * 1000;
  return role === "owner" || role === "admin";
}
/** Chats the member sees in the main list: joined, not archived (unless asked). Invitations are listed apart. */
export function splitInbox(rows: readonly GroupSummary[], showArchived = false) {
  return {
    invitations: rows.filter((r) => r.status === "invited"),
    groups: rows.filter((r) => r.status === "active" && r.archived === showArchived),
    archivedCount: rows.filter((r) => r.status === "active" && r.archived).length,
    unread: rows.reduce((n, r) => n + (r.status === "active" && !r.muted && !r.archived ? r.unread : 0), 0),
  };
}
const REASON_TEXT: Record<string, string> = {
  invited: "Invitation sent",
  already_member: "Already in this group",
  already_invited: "Already invited",
  group_full: "This group is full",
  unavailable: "This member can't be invited right now",
  self: "You are already in this group",
  not_member: "That person is not in this group",
  transfer_first: "Make another member the owner before you leave",
  slow_down: "You're going too fast. Try again in a moment",
  too_many_groups: "You've created the most groups allowed for today",
  too_late: "Messages can be edited for 3 minutes",
  unsend_too_late: "Messages can be unsent for 3 minutes. You can still delete it for yourself.",
  too_many_pins: "This group already has 20 pinned messages",
  too_many_reactions: "You've added the most reactions allowed on one message",
};
export const groupReasonText = (reason: string | null | undefined) => REASON_TEXT[reason ?? ""] ?? "That could not be done";
/** Text split into plain parts and @mentions, for display. */
export function mentionParts(text: string): { text: string; mention: boolean }[] {
  const out: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(/@[A-Za-z0-9_.]{2,30}/g)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ text: text.slice(last, at), mention: false });
    out.push({ text: m[0], mention: true });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mention: false });
  return out;
}

// ---- Database access -------------------------------------------------------------------------------------

type DbError = { code?: string; message?: string } | null;
type Answer = PromiseLike<{ data: unknown; error: DbError }>;
/* eslint-disable @typescript-eslint/no-explicit-any */
export type GroupDb = { rpc: (fn: string, args?: any) => Answer; from: (table: string) => any };

export type GroupResult<T> =
  | { status: "ok"; value: T }
  | { status: "unavailable" } // Group Messaging is not switched on (or was closed); nothing was done
  | { status: "refused"; reason: string; message: string }
  | { status: "error"; message: string };

/** True when the feature itself is absent or closed, as opposed to a rule refusing this member. */
export function groupsMissing(error: DbError): boolean {
  if (!error) return false;
  const code = error.code ?? "", text = error.message ?? "";
  return code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01"
    || (code === "42501" && /^permission denied for (function|table|schema|relation)/i.test(text));
}
function failure<T>(error: DbError): GroupResult<T> {
  if (groupsMissing(error)) return { status: "unavailable" };
  const text = (error?.message ?? "").trim();
  const plain = !text || /violates|syntax|relation|column|JSON|schema cache/i.test(text) ? "That could not be done. Please try again." : text;
  if (error?.code === "42501" || error?.code === "22023") return { status: "refused", reason: "rule", message: plain };
  return { status: "error", message: plain };
}
async function step<T extends Record<string, unknown>>(db: GroupDb, fn: string, args: Record<string, unknown>): Promise<GroupResult<T>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) return failure(error);
  const r = (data ?? {}) as T & { ok?: boolean; reason?: string };
  if (r.ok === false) return { status: "refused", reason: r.reason ?? "rule", message: groupReasonText(r.reason) };
  return { status: "ok", value: r };
}
async function read<T>(q: Answer): Promise<GroupResult<T>> {
  const { data, error } = await q;
  return error ? failure(error) : { status: "ok", value: data as T };
}

export const loadGroupInbox = (db: GroupDb) => read<GroupSummary[]>(db.rpc("chat_group_inbox"));
export type CreatedGroup = { group_id: string; invited: number; skipped: { user_id: string; reason: string }[] };
export const createGroup = (db: GroupDb, name: string, description: string, memberIds: string[]) =>
  step<CreatedGroup>(db, "create_chat_group", { _name: name, _description: description, _member_ids: memberIds });
export const inviteToGroup = (db: GroupDb, groupId: string, userId: string) => step(db, "invite_to_chat_group", { _group_id: groupId, _user_id: userId });
export const answerGroupInvite = (db: GroupDb, groupId: string, accept: boolean) => step(db, "answer_chat_group_invite", { _group_id: groupId, _accept: accept });
export const leaveGroup = (db: GroupDb, groupId: string) => step<{ closed?: boolean }>(db, "leave_chat_group", { _group_id: groupId });
export const removeGroupMember = (db: GroupDb, groupId: string, userId: string) => step(db, "remove_chat_group_member", { _group_id: groupId, _user_id: userId });
export const setGroupRole = (db: GroupDb, groupId: string, userId: string, role: "admin" | "member") =>
  step(db, "set_chat_group_role", { _group_id: groupId, _user_id: userId, _role: role });
export const transferGroup = (db: GroupDb, groupId: string, userId: string) => step(db, "transfer_chat_group_ownership", { _group_id: groupId, _user_id: userId });
export const updateGroup = (db: GroupDb, groupId: string, name: string, description: string) =>
  step(db, "update_chat_group", { _group_id: groupId, _name: name, _description: description });
export const sendGroupMessage = (db: GroupDb, groupId: string, content: string, replyTo: string | null = null, share: GroupShare | null = null) =>
  step<{ id: string }>(db, "send_chat_group_message", { _group_id: groupId, _content: content, _reply_to_id: replyTo, _share: share });
export const editGroupMessage = (db: GroupDb, messageId: string, content: string) => step(db, "edit_chat_group_message", { _message_id: messageId, _content: content });
export const deleteGroupMessage = (db: GroupDb, messageId: string) => step<{ event?: string }>(db, "delete_chat_group_message", { _message_id: messageId });
export const pinGroupMessage = (db: GroupDb, messageId: string, pin: boolean) => step(db, "pin_chat_group_message", { _message_id: messageId, _pin: pin });
export const reactToGroupMessage = (db: GroupDb, messageId: string, emoji: string, on: boolean) =>
  step(db, "react_chat_group_message", { _message_id: messageId, _emoji: emoji, _on: on });
export const setGroupPrefs = (db: GroupDb, groupId: string, prefs: { muted?: boolean; archived?: boolean }) =>
  step(db, "set_chat_group_prefs", { _group_id: groupId, _muted: prefs.muted ?? null, _archived: prefs.archived ?? null });
export const markGroupRead = (db: GroupDb, groupId: string) => step(db, "mark_chat_group_read", { _group_id: groupId });
export const setGroupMemberLimit = (db: GroupDb, limit: number) => step<{ member_limit: number }>(db, "set_chat_group_member_limit", { _limit: limit });

export async function loadGroup(db: GroupDb, groupId: string): Promise<GroupResult<GroupInfo | null>> {
  return read<GroupInfo | null>(db.from("chat_groups").select("id,name,description,owner_id,closed_at,picture_path").eq("id", groupId).maybeSingle());
}
/** Which of these groups have a picture, for the group list. */
export const loadGroupPictures = (db: GroupDb, groupIds: string[]) =>
  read<{ id: string; picture_path: string | null }[]>(db.from("chat_groups").select("id,picture_path").in("id", groupIds).not("picture_path", "is", null));
export const loadGroupMembers = (db: GroupDb, groupId: string) =>
  read<GroupMember[]>(db.from("chat_group_members").select("group_id,user_id,role,status,joined_at,invited_by").eq("group_id", groupId).in("status", ["active", "invited"]).order("joined_at", { ascending: true, nullsFirst: false }));
const MESSAGE_COLUMNS = "id,group_id,sender_id,sender_username,kind,content,share,reply_to_id,mentions,pinned_at,edited_at,deleted_at,deleted_by,created_at";
// Group files (photos, videos, documents, voice) need the separately approved database step. Until a read
// proves the file column exists, messages are read without it and the screens offer no file controls.
let mediaColumn: boolean | null = null;
/** True only after a read returned the file column; null while unknown. */
export const groupMediaAvailable = (): boolean | null => mediaColumn;
/** Forget what was learned (a different account signed in, or a test). */
export const resetGroupMediaAvailability = (): void => { mediaColumn = null; };
async function readMessages(db: GroupDb, build: (columns: string) => Answer): Promise<GroupResult<GroupMessage[]>> {
  if (mediaColumn !== false) {
    const { data, error } = await build(`${MESSAGE_COLUMNS},attachment`);
    if (!error) { mediaColumn = true; return { status: "ok", value: data as GroupMessage[] }; }
    if (error.code !== "42703" && !/attachment/i.test(error.message ?? "")) return failure(error);
    mediaColumn = false;
  }
  return read<GroupMessage[]>(build(MESSAGE_COLUMNS));
}
/** The sender's own private folder for one group; the database refuses any other path. */
export const groupMediaFolder = (userId: string, groupId: string): string => `${userId}/groups/${groupId}`;
/** Posts an already uploaded file as a group message. The database rechecks membership, folder, type and size. */
export const sendGroupMedia = (db: GroupDb, groupId: string, attachment: GroupAttachment, replyTo: string | null = null) =>
  step<{ id: string }>(db, "send_chat_group_media", { _group_id: groupId, _attachment: attachment, _reply_to_id: replyTo });
/** The newest messages, oldest first. `before` loads the page above what is on screen. */
export async function loadGroupMessages(db: GroupDb, groupId: string, before: string | null = null, limit = 60): Promise<GroupResult<GroupMessage[]>> {
  const r = await readMessages(db, (columns) => {
    const q = db.from("chat_group_messages").select(columns).eq("group_id", groupId).order("created_at", { ascending: false }).limit(limit);
    return before ? q.lt("created_at", before) : q;
  });
  return r.status === "ok" ? { status: "ok", value: [...r.value].reverse() } : r;
}
export const loadPinnedGroupMessages = (db: GroupDb, groupId: string) =>
  readMessages(db, (columns) => db.from("chat_group_messages").select(columns).eq("group_id", groupId).not("pinned_at", "is", null).order("pinned_at", { ascending: false }).limit(20));
export const loadGroupReactions = (db: GroupDb, groupId: string) =>
  read<GroupReaction[]>(db.from("chat_group_reactions").select("message_id,user_id,emoji").eq("group_id", groupId).limit(2000));
export async function loadGroupMemberLimit(db: GroupDb): Promise<GroupResult<number>> {
  const r = await read<{ member_limit: number } | null>(db.from("chat_group_config").select("member_limit").maybeSingle());
  return r.status === "ok" ? { status: "ok", value: r.value?.member_limit ?? 50 } : r;
}
export async function loadGroupAddChoice(db: GroupDb, userId: string): Promise<GroupResult<GroupAddChoice>> {
  const r = await read<{ who_can_add: GroupAddChoice } | null>(db.from("chat_group_privacy").select("who_can_add").eq("user_id", userId).maybeSingle());
  return r.status === "ok" ? { status: "ok", value: r.value?.who_can_add ?? "everyone" } : r;
}
export async function saveGroupAddChoice(db: GroupDb, userId: string, choice: GroupAddChoice): Promise<GroupResult<GroupAddChoice>> {
  if (!GROUP_ADD_CHOICES.includes(choice)) return { status: "refused", reason: "rule", message: "Choose one of the listed options" };
  const { error } = await db.from("chat_group_privacy").upsert({ user_id: userId, who_can_add: choice, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return error ? failure(error) : { status: "ok", value: choice };
}

// ---- Delivery and read marks (recorded events only) --------------------------------------------------------
export type GroupReceiptRow = { user_id: string; delivered_at: string | null; read_at: string | null };
/** What the other current members' devices received and, where both sides share read receipts, read. */
export const loadGroupReceipts = (db: GroupDb, groupId: string) => read<GroupReceiptRow[]>(db.rpc("chat_group_receipts", { _group_id: groupId }));
/** Records that this member's device has received the messages waiting in their groups. */
export const markGroupsDelivered = (db: GroupDb) => read<number>(db.rpc("mark_chat_groups_delivered"));
