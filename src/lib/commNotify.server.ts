// Server-only fan-out for private messages, reactions, replies and mentions.
// Every send re-derives the facts from the database: the browser only names the message.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendPushToUsers } from "@/server/push.server";
import { sendSms } from "@/server/sms.server";
import { sendTemplateEmail } from "@/lib/email-templates/send-email";
import { groupPictureMime, groupPictureViewAllowed } from "@/lib/groupPicture";
import { eventChannelOn, groupFileAllowed, mentionedUsernames, privateShowPhotoAllowed, type NotifyEvent } from "@/lib/messaging";

const db = supabaseAdmin as any;
const FRESH_MS = 3 * 60_000;

type Notice = { type: string; body: string; link: string; title: string; pushBody: string; emailHeadline: string };

function inQuietHours(p: any): boolean {
  if (!p?.quiet_start || !p?.quiet_end) return false;
  try {
    const now = new Intl.DateTimeFormat("en-GB", { timeZone: p.timezone || "UTC", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const s = String(p.quiet_start).slice(0, 5), e = String(p.quiet_end).slice(0, 5);
    return s <= e ? now >= s && now <= e : now >= s || now <= e;
  } catch { return false; }
}

async function blockedEitherWay(a: string, b: string): Promise<boolean> {
  const { data } = await db.from("user_blocks").select("blocker_id")
    .or(`and(blocker_id.eq.${a},blocked_id.eq.${b}),and(blocker_id.eq.${b},blocked_id.eq.${a})`).limit(1);
  return !!data?.length;
}

/** True when this person already got the same kind of notice for the same place very recently (anti-spam batching). */
async function recentlyNotified(userId: string, type: string, link: string, minutes: number): Promise<boolean> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { data } = await db.from("notifications").select("id").eq("user_id", userId).eq("type", type).eq("link", link).gte("created_at", since).limit(1);
  return !!data?.length;
}

/** Bell always (subject to the member's category switch); push, email and SMS only where the member turned that event on. */
async function deliver(userId: string, event: NotifyEvent, n: Notice, opts: { bellOnly?: boolean; skipBell?: boolean; batched?: boolean } = {}) {
  const result = { bell: false, push: 0, email: false, sms: false };
  const batched = opts.batched ?? (await recentlyNotified(userId, n.type, n.link, 10));
  if (!opts.skipBell) {
    const bell = await db.rpc("notify_user", { _user_id: userId, _type: n.type, _category: "social", _body: n.body.slice(0, 480), _link: n.link });
    result.bell = !bell.error && !!bell.data;
  }
  if (opts.bellOnly) return result;

  const { data: prefs } = await db.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle();
  const ev = prefs?.event_prefs;
  if (eventChannelOn(ev, event, "push")) {
    const r = await sendPushToUsers([userId], { title: n.title, body: n.pushBody, url: n.link, tag: `${n.type}:${n.link}` }, "social").catch(() => null);
    result.push = r?.sent ?? 0;
  }
  // Email and SMS: opt-in only, never during quiet hours, and at most one per conversation every 10 minutes.
  if (!prefs || batched || inQuietHours(prefs) || prefs.cat_social === false) return result;
  const wantsEmail = prefs.email_enabled && eventChannelOn(ev, event, "email");
  const wantsSms = prefs.sms_enabled && prefs.sms_consent_at && eventChannelOn(ev, event, "sms");
  if (!wantsEmail && !wantsSms) return result;
  const { data: profile } = await db.from("profiles").select("email, phone, phone_verified").eq("id", userId).maybeSingle();
  if (wantsEmail && profile?.email) {
    try {
      const r = await sendTemplateEmail("activity-notice", profile.email, {
        templateData: { headline: n.emailHeadline, detail: "Open PullBid Live to see it and reply.", path: n.link },
      });
      result.email = r.sent;
    } catch (e) { console.error("activity email failed", (e as Error)?.message); }
  }
  if (wantsSms && profile?.phone && profile.phone_verified) {
    const r = await sendSms(String(profile.phone), `PullBid Live: ${n.emailHeadline}. https://pullbidlive.com${n.link}`);
    result.sms = r.sent;
  }
  return result;
}

export async function notifyDirectMessage(callerId: string, messageId: string) {
  const { data: m } = await db.from("direct_messages").select("*").eq("id", messageId).maybeSingle();
  if (!m || m.sender_id !== callerId || m.deleted_at) return { ok: false as const, reason: "not_found" };
  if (Date.now() - new Date(m.created_at).getTime() > FRESH_MS) return { ok: false as const, reason: "stale" };
  if (await blockedEitherWay(m.sender_id, m.recipient_id)) return { ok: false as const, reason: "blocked" };
  const { data: settings } = await db.from("dm_conversation_settings").select("muted").eq("user_id", m.recipient_id).eq("other_id", m.sender_id).maybeSingle();
  if (settings?.muted) return { ok: true as const, muted: true };
  const { data: req } = await db.from("message_requests").select("status")
    .or(`and(sender_id.eq.${m.sender_id},recipient_id.eq.${m.recipient_id}),and(sender_id.eq.${m.recipient_id},recipient_id.eq.${m.sender_id})`).eq("status", "accepted").limit(1);
  const name = m.sender_username || "Someone";
  const summary = m.kind === "voice" ? "sent a voice message" : m.kind === "attachment" ? "sent an attachment"
    : m.safety_flag ? "sent you a message" : String(m.content || "").slice(0, 80);
  const plain = m.kind === "text" || m.kind === "emoji" || !m.kind;
  const r = await deliver(m.recipient_id, "dm", {
    type: "message", link: `/messages/${m.sender_id}`,
    body: plain && !m.safety_flag ? `@${name}: ${summary}` : `@${name} ${summary}`,
    title: `@${name}`, pushBody: plain && !m.safety_flag ? summary : `@${name} ${summary}`,
    emailHeadline: `@${name} sent you a message`,
  }, { bellOnly: !req?.length }); // a not-yet-accepted request never triggers push, email or SMS
  return { ok: true as const, ...r };
}

/**
 * Tells the other current members about a group message the caller just sent. Message alerts never go to the
 * general bell: unread group messages are counted by Chat itself, so this sends push only, to members who
 * have not muted the group, and never email or text for each message.
 */
export async function notifyGroupMessage(callerId: string, messageId: string) {
  const { data: m } = await db.from("chat_group_messages").select("id, group_id, sender_id, sender_username, kind, content, deleted_at, created_at, mentions").eq("id", messageId).maybeSingle();
  if (!m || m.sender_id !== callerId || m.deleted_at || m.kind === "system") return { ok: false as const, reason: "not_found" };
  if (Date.now() - new Date(m.created_at).getTime() > FRESH_MS) return { ok: false as const, reason: "stale" };
  const { data: g } = await db.from("chat_groups").select("name, closed_at").eq("id", m.group_id).maybeSingle();
  if (!g || g.closed_at) return { ok: false as const, reason: "not_found" };
  const { data: members } = await db.from("chat_group_members").select("user_id, muted").eq("group_id", m.group_id).eq("status", "active").neq("user_id", callerId).limit(200);
  const targets = ((members ?? []) as { user_id: string; muted: boolean }[]).filter((x) => !x.muted).map((x) => x.user_id);
  if (!targets.length) return { ok: true as const, push: 0 };
  const list = targets.join(",");
  const { data: blocks } = await db.from("user_blocks").select("blocker_id, blocked_id")
    .or(`and(blocker_id.eq.${callerId},blocked_id.in.(${list})),and(blocked_id.eq.${callerId},blocker_id.in.(${list}))`);
  const blocked = new Set(((blocks ?? []) as { blocker_id: string; blocked_id: string }[]).map((b) => (b.blocker_id === callerId ? b.blocked_id : b.blocker_id)));
  const name = m.sender_username || "Someone";
  const preview = m.kind === "text" ? String(m.content || "").slice(0, 80) : "sent a message";
  const link = `/messages/group/${m.group_id}`;
  const mentions = new Set<string>((m.mentions ?? []) as string[]);
  let push = 0;
  for (const t of targets.filter((x) => !blocked.has(x)).slice(0, 100)) {
    const r = await deliver(t, mentions.has(t) ? "mention" : "group", {
      type: "message", link, body: `@${name} in ${g.name}: ${preview}`, title: String(g.name).slice(0, 60),
      pushBody: `@${name}: ${preview}`, emailHeadline: `New message in ${g.name}`,
    }, { skipBell: true, batched: true });
    push += r.push;
  }
  return { ok: true as const, push };
}

/** Tells the other person about a message request the caller just sent or answered. The request row decides who is told and what. */
export async function notifyMessageRequest(callerId: string, otherId: string) {
  const { data: rows } = await db.from("message_requests").select("sender_id, recipient_id, status")
    .or(`and(sender_id.eq.${callerId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${callerId})`)
    .order("created_at", { ascending: false }).limit(1);
  const r = rows?.[0];
  if (!r) return { ok: false as const, reason: "not_found" };
  if (await blockedEitherWay(callerId, otherId)) return { ok: false as const, reason: "blocked" };
  const { data: me } = await db.from("profiles").select("username").eq("id", callerId).maybeSingle();
  const name = me?.username || "Someone";
  let what: string, link = "/messages";
  if (r.sender_id === callerId && r.status === "pending") what = "wants to message you";
  else if (r.recipient_id === callerId && r.status === "accepted") { what = "accepted your message request"; link = `/messages/${callerId}`; }
  else if (r.recipient_id === callerId && r.status === "declined") what = "declined your message request";
  else return { ok: false as const, reason: "nothing_to_send" };
  // One notice per person and place every 10 minutes, and never push, email or SMS for a request.
  if (await recentlyNotified(otherId, "message", link, 10)) return { ok: true as const, batched: true };
  const sent = await deliver(otherId, "dm", {
    type: "message", link, body: `@${name} ${what}`, title: `@${name}`, pushBody: what, emailHeadline: `@${name} ${what}`,
  }, { bellOnly: true, batched: true });
  return { ok: true as const, ...sent };
}

export async function notifyReaction(callerId: string, scope: "dm" | "live", messageId: string, emoji: string) {
  const { data: reaction } = await db.from("message_reactions").select("created_at, stream_id")
    .eq("scope", scope).eq("message_id", messageId).eq("user_id", callerId).eq("emoji", emoji).maybeSingle();
  if (!reaction || Date.now() - new Date(reaction.created_at).getTime() > FRESH_MS) return { ok: false as const, reason: "not_found" };
  const { data: me } = await db.from("profiles").select("username").eq("id", callerId).maybeSingle();
  const name = me?.username || "Someone";
  let target: string | null = null, link = "/messages";
  if (scope === "dm") {
    const { data: m } = await db.from("direct_messages").select("sender_id, recipient_id, deleted_at").eq("id", messageId).maybeSingle();
    if (!m || m.deleted_at || ![m.sender_id, m.recipient_id].includes(callerId)) return { ok: false as const, reason: "not_found" };
    target = m.sender_id === callerId ? null : m.sender_id; link = `/messages/${callerId}`;
    if (target) {
      const { data: s } = await db.from("dm_conversation_settings").select("muted").eq("user_id", target).eq("other_id", callerId).maybeSingle();
      if (s?.muted) return { ok: true as const, muted: true };
    }
  } else {
    const { data: c } = await db.from("chat_messages").select("user_id, stream_id, deleted_at").eq("id", messageId).maybeSingle();
    if (!c || c.deleted_at) return { ok: false as const, reason: "not_found" };
    target = c.user_id && c.user_id !== callerId ? c.user_id : null; link = `/live/${c.stream_id}`;
  }
  if (!target || (await blockedEitherWay(callerId, target))) return { ok: true as const, skipped: true };
  if (await recentlyNotified(target, "like", link, 10)) return { ok: true as const, batched: true };
  const text = `@${name} reacted ${emoji} to your ${scope === "dm" ? "message" : "comment"}`;
  const r = await deliver(target, "reaction", { type: "like", link, body: text, title: "New reaction", pushBody: text, emailHeadline: text });
  return { ok: true as const, ...r };
}

export async function notifyChatMessage(callerId: string, messageId: string) {
  const { data: c } = await db.from("chat_messages").select("*").eq("id", messageId).maybeSingle();
  if (!c || c.user_id !== callerId || c.deleted_at || c.audience !== "public" || c.is_system) return { ok: false as const, reason: "not_found" };
  if (Date.now() - new Date(c.created_at).getTime() > FRESH_MS) return { ok: false as const, reason: "stale" };
  const link = `/live/${c.stream_id}`;
  const preview = String(c.content || "").slice(0, 80);
  const done = new Set<string>([callerId]);
  let sent = 0;

  if (c.reply_to_id) {
    const { data: parent } = await db.from("chat_messages").select("user_id, stream_id, deleted_at").eq("id", c.reply_to_id).maybeSingle();
    const t = parent && !parent.deleted_at && parent.stream_id === c.stream_id ? parent.user_id : null;
    if (t && !done.has(t)) {
      done.add(t);
      if (!(await blockedEitherWay(callerId, t)) && !(await recentlyNotified(t, "reply", link, 2))) {
        await deliver(t, "reply", { type: "reply", link, body: `@${c.username} replied: ${preview}`, title: `@${c.username} replied`, pushBody: preview, emailHeadline: `@${c.username} replied to your comment in a live show` });
        sent++;
      }
    }
  }
  const names = mentionedUsernames(c.content);
  if (names.length) {
    const { data: people } = await db.from("profiles").select("id, username").in("username", names).limit(5);
    for (const p of people ?? []) {
      if (done.has(p.id)) continue;
      done.add(p.id);
      if (await blockedEitherWay(callerId, p.id)) continue; // a block also stops mentions
      if (await recentlyNotified(p.id, "mention", link, 2)) continue;
      await deliver(p.id, "mention", { type: "mention", link, body: `@${c.username} mentioned you: ${preview}`, title: `@${c.username} mentioned you`, pushBody: preview, emailHeadline: `@${c.username} mentioned you in a live show` });
      sent++;
    }
  }
  return { ok: true as const, notified: sent };
}

/** Authorizes one attachment read. Returns the stored object and its declared type, or null. */
export async function authorizeMessageMedia(viewerId: string | null, scope: string, messageId: string): Promise<{ path: string; mime: string; name: string | null } | null> {
  if (scope === "dm") {
    if (!viewerId) return null;
    const { data: m } = await db.from("direct_messages").select("sender_id, recipient_id, attachment, deleted_at").eq("id", messageId).maybeSingle();
    if (!m || m.deleted_at || !m.attachment?.path || ![m.sender_id, m.recipient_id].includes(viewerId)) return null;
    if (await blockedEitherWay(m.sender_id, m.recipient_id)) return null;
    return { path: String(m.attachment.path), mime: String(m.attachment.mime || ""), name: m.attachment.name ? String(m.attachment.name) : null };
  }
  if (scope === "group") {
    // Group files: only a member who is in the group right now, never after leaving or being removed, and never
    // once the message was unsent or removed. A missing file column (step not approved) reads as "not found".
    if (!viewerId) return null;
    const { data: g, error } = await db.from("chat_group_messages").select("group_id, kind, attachment, deleted_at").eq("id", messageId).maybeSingle();
    if (error || !g || g.deleted_at || !["attachment", "voice"].includes(String(g.kind)) || !g.attachment?.path) return null;
    const [{ data: member }, { data: group }] = await Promise.all([
      db.from("chat_group_members").select("status").eq("group_id", g.group_id).eq("user_id", viewerId).maybeSingle(),
      db.from("chat_groups").select("closed_at").eq("id", g.group_id).maybeSingle(),
    ]);
    if (!groupFileAllowed(member?.status, group ? group.closed_at : undefined)) return null;
    return { path: String(g.attachment.path), mime: String(g.attachment.mime || ""), name: g.attachment.name ? String(g.attachment.name) : null };
  }
  if (scope === "group-picture") {
    // A group's picture: the id is the group. Shown only to its current members and invited people while it is open.
    if (!viewerId) return null;
    const [{ data: member }, { data: group }] = await Promise.all([
      db.from("chat_group_members").select("status").eq("group_id", messageId).eq("user_id", viewerId).maybeSingle(),
      db.from("chat_groups").select("picture_path, closed_at").eq("id", messageId).maybeSingle(),
    ]);
    const mime = group?.picture_path ? groupPictureMime(String(group.picture_path)) : null;
    if (!group || !mime || !groupPictureViewAllowed(member?.status, group.closed_at)) return null;
    return { path: String(group.picture_path), mime, name: null };
  }
  if (scope === "live") {
    const { data: c } = await db.from("chat_messages").select("user_id, stream_id, image_path, deleted_at, audience").eq("id", messageId).maybeSingle();
    if (!c || c.deleted_at || !c.image_path || c.audience !== "public") return null;
    // Private shows: only the host and currently admitted co-hosts, the same audience the database uses for the show itself.
    const { data: show } = await db.from("live_streams").select("is_private, seller_id, status, is_active").eq("id", c.stream_id).maybeSingle();
    let admitted = false;
    if (show?.is_private && viewerId && viewerId !== show.seller_id) {
      const [part, invite, request] = await Promise.all([
        db.from("stream_collab_participants").select("id").eq("stream_id", c.stream_id).eq("user_id", viewerId).limit(1),
        db.from("stream_collab_invites").select("id").eq("stream_id", c.stream_id).eq("host_id", show.seller_id).eq("invitee_id", viewerId).eq("status", "accepted").limit(1),
        db.from("stream_collab_join_requests").select("id").eq("stream_id", c.stream_id).eq("host_id", show.seller_id).eq("requester_id", viewerId).eq("status", "accepted").limit(1),
      ]);
      admitted = !!part.data?.length && (!!invite.data?.length || !!request.data?.length);
    }
    if (!privateShowPhotoAllowed(show, viewerId, admitted)) return null;
    // Photo approval: a viewer's photo is sent only to its sender and the show's team until the host or a
    // moderator approves it, and to nobody once declined. Before that database step exists the status cannot be
    // read, and photos behave as they did.
    const review = await db.from("chat_messages").select("image_status").eq("id", messageId).maybeSingle();
    const status = review.error ? null : (review.data as { image_status?: string | null } | null)?.image_status ?? null;
    if (status === "declined") return null;
    if (status === "pending") {
      const team = viewerId === c.user_id || viewerId === show?.seller_id
        || (!!viewerId && !!show && !!(await db.from("stream_moderators").select("id").eq("stream_id", c.stream_id).eq("host_id", show.seller_id).eq("mod_user_id", viewerId).eq("grant_source", "manual").limit(1)).data?.length);
      if (!viewerId || !team) return null;
    }
    if (viewerId && c.user_id && (await blockedEitherWay(viewerId, c.user_id))) return null;
    const ext = String(c.image_path).split(".").pop()?.toLowerCase();
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
    return { path: String(c.image_path), mime, name: null };
  }
  return null;
}

const lastPostAlert = new Map<string, number>();
/** Push/email/text for a comment or reaction on someone's post. The bell entry is already written by the database. */
export async function notifyPostActivity(actorId: string, ownerId: string | null | undefined, event: "comment" | "reaction" | "repost", link: string) {
  if (!ownerId || ownerId === actorId) return;
  if (await blockedEitherWay(actorId, ownerId)) return;
  const key = `${actorId}:${ownerId}:${event}:${link}`; const now = Date.now();
  const batched = now - (lastPostAlert.get(key) ?? 0) < 10 * 60_000; // best-effort per-worker cap; quiet hours and opt-ins still apply
  lastPostAlert.set(key, now);
  if (lastPostAlert.size > 500) lastPostAlert.clear();
  const { data: me } = await db.from("profiles").select("username").eq("id", actorId).maybeSingle();
  const text = `@${me?.username || "Someone"} ${event === "comment" ? "commented on" : event === "repost" ? "reposted" : "reacted to"} your post`;
  if (batched) return;
  // A repost has no database-made bell alert, so it gets one here; it follows the member's "Reactions" choices.
  if (event === "repost") { await deliver(ownerId, "reaction", { type: "system", link, body: text, title: "PullBid Live", pushBody: text, emailHeadline: text }, { batched: false }); return; }
  await deliver(ownerId, event, { type: event === "comment" ? "comment" : "like", link, body: text, title: "PullBid Live", pushBody: text, emailHeadline: text }, { skipBell: true, batched: false });
}

/** Push recipients for a "now live" alert, minus anyone who turned that push off in their per-activity choices. */
export async function filterLiveStartPush(userIds: string[]): Promise<string[]> {
  if (!userIds.length) return userIds;
  const res = await db.from("notification_preferences").select("user_id, event_prefs").in("user_id", userIds);
  if (res.error) return userIds; // before the database update there are no per-activity choices
  const off = new Set((res.data ?? []).filter((r: any) => !eventChannelOn(r.event_prefs, "live_start", "push")).map((r: any) => r.user_id));
  return userIds.filter((id) => !off.has(id));
}
