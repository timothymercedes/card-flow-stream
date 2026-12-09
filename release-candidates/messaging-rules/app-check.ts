// Runs the messaging rules through a real data API in front of the throwaway database, signed in as invented
// members and as a visitor, using the app's own group code (src/lib/groupChat.ts, copied here by run.sh).
import { createHmac } from "node:crypto";
import { PostgrestClient } from "/dev-server/node_modules/@supabase/postgrest-js";
import * as g from "./groupChat";
import { groupReceipt } from "./messageRules";

const [url, secret, phase] = [process.env["API_URL"]!, process.env["JWT_SECRET"]!, process.env["PHASE"]!];
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function token(role: string, sub?: string) {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ role, ...(sub ? { sub } : {}), exp: Math.floor(Date.now() / 1000) + 900 }))}`;
  return `${body}.${b64(createHmac("sha256", secret).update(body).digest())}`;
}
/* eslint-disable @typescript-eslint/no-explicit-any */
const as = (role: string, sub?: string) => new PostgrestClient(url, { headers: { Authorization: `Bearer ${token(role, sub)}` } }) as any;
const id = (c: string) => `${c.repeat(8)}-0000-4000-8000-0000000000${c}${c}`;
const [A, B, C] = [id("a"), id("b"), id("c")] as [string, string, string];
const [a, b, c, visitor] = [as("authenticated", A), as("authenticated", B), as("authenticated", C), as("anon")];
const D = (n: number) => `d0000000-0000-4000-8000-00000000000${n}`;
let failed = 0, n = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want); n++; if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} app ${String(n).padStart(3)}  ${name}${ok ? "" : ` -> got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
}
const rpc = async (db: any, fn: string, args: object = {}) => { const r = await db.rpc(fn, args); return r.error ? `refused: ${r.error.message}` : r.data === null || r.data === undefined ? "ok" : r.data; };
const refused = async (q: PromiseLike<{ error: unknown }>) => ((await q).error ? "refused" : "allowed");
const dm = async (db: any, mid: string) => (await db.from("direct_messages").select("content,created_at,edited_at,deleted_at").eq("id", mid).maybeSingle()).data;
const hiddenOf = async (db: any) => ((await db.from("message_hidden_for_me").select("message_id,scope").order("message_id")).data ?? []).map((r: any) => `${r.scope}:${r.message_id.slice(-1)}`).sort();
const st = (r: g.GroupResult<unknown>) => (r.status === "refused" ? `refused:${r.reason}` : r.status);
const val = <T,>(r: g.GroupResult<T>): T => { if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`); return r.value; };
const groupOf = async () => val(await g.loadGroupInbox(a)).find((r) => r.name === "Three Minute Club")!.group_id;
const byText = async (db: any, gid: string) => Object.fromEntries(val(await g.loadGroupMessages(db, gid)).map((m) => [m.content, m]));

if (phase === "applied") {
  // ---- Private messages: three-minute edit ----
  const before = await dm(a, D(1));
  check("the sender edits a message sent moments ago", await rpc(a, "dm_edit", { _id: D(1), _content: "fresh one (fixed)" }), "ok");
  const after = await dm(a, D(1));
  check("the edit is saved, the original sent time is untouched and the last-edited time is recorded separately", [after.content, after.created_at === before.created_at, !!after.edited_at, after.edited_at !== after.created_at], ["fresh one (fixed)", true, true, true]);
  check("the other person sees the edited text and the Edited time", [(await dm(b, D(1))).content, !!(await dm(b, D(1))).edited_at], ["fresh one (fixed)", true]);
  check("a message sent 60 seconds ago can still be edited", await rpc(a, "dm_edit", { _id: D(3), _content: "a minute old (fixed)" }), "ok");
  check("a message sent 181 seconds ago can no longer be edited", await rpc(a, "dm_edit", { _id: D(2), _content: "too late" }), "refused: Messages can be edited for 3 minutes");
  check("...and its text is unchanged", (await dm(a, D(2))).content, "old one");
  check("the other person cannot edit the sender's message", await rpc(b, "dm_edit", { _id: D(1), _content: "hijack" }), "refused: Message not found");
  check("a stranger cannot edit it", await rpc(c, "dm_edit", { _id: D(1), _content: "hijack" }), "refused: Message not found");
  check("a visitor cannot edit it", String(await rpc(visitor, "dm_edit", { _id: D(1), _content: "hijack" })).startsWith("refused"), true);
  await a.from("direct_messages").update({ content: "rewritten around the rule" }).eq("id", D(2));
  check("the sender cannot rewrite an old message directly, around the edit step", (await dm(a, D(2))).content, "old one");
  check("the other person cannot rewrite it directly either", [await refused(b.from("direct_messages").update({ content: "rewritten" }).eq("id", D(2))), (await dm(a, D(2))).content], ["refused", "old one"]);
  check("the other person can still mark it read, which changes nothing else", [await refused(b.from("direct_messages").update({ read: true }).eq("id", D(2))), (await dm(a, D(2))).content], ["allowed", "old one"]);
  check("the sender cannot move the sent time to reopen the three minutes", [(await a.from("direct_messages").update({ created_at: new Date().toISOString() }).eq("id", D(2)).select("id")).data?.length ?? 0, await rpc(a, "dm_edit", { _id: D(2), _content: "too late" })], [0, "refused: Messages can be edited for 3 minutes"]);

  // ---- Private messages: three-minute unsend ----
  check("the sender unsends a fresh message for everyone", await rpc(a, "dm_unsend", { _id: D(4) }), "ok");
  const gone = await dm(b, D(4));
  check("the other person now sees an empty unsent message", [gone.content, !!gone.deleted_at], ["", true]);
  check("a message sent 181 seconds ago can no longer be unsent", await rpc(a, "dm_unsend", { _id: D(5) }), "refused: Messages can be unsent for 3 minutes");
  check("...and the other person still has it", (await dm(b, D(5))).content, "old to unsend");
  check("the other person cannot unsend the sender's message", await rpc(b, "dm_unsend", { _id: D(1) }), "refused: Message not found");
  check("a visitor cannot unsend", String(await rpc(visitor, "dm_unsend", { _id: D(1) })).startsWith("refused"), true);

  // ---- Delete for me ----
  check("after the three minutes the recipient can still delete the message for themself", await refused(b.from("message_hidden_for_me").insert({ user_id: B, scope: "dm", message_id: D(5) })), "allowed");
  check("...and so can the sender", await refused(a.from("message_hidden_for_me").insert({ user_id: A, scope: "dm", message_id: D(5) })), "allowed");
  check("each member sees only their own list", [await hiddenOf(a), await hiddenOf(b), await hiddenOf(c)], [["dm:5"], ["dm:5"], []]);
  check("deleting for me removes nobody's copy", [(await dm(a, D(5))).content, (await dm(b, D(5))).content], ["old to unsend", "old to unsend"]);
  check("a stranger cannot list a message they cannot read", await refused(c.from("message_hidden_for_me").insert({ user_id: C, scope: "dm", message_id: D(5) })), "refused");
  check("nobody can add to another member's list", await refused(a.from("message_hidden_for_me").insert({ user_id: B, scope: "dm", message_id: D(1) })), "refused");
  check("an unknown kind of message is refused", await refused(a.from("message_hidden_for_me").insert({ user_id: A, scope: "live", message_id: D(1) })), "refused");
  check("a visitor cannot read or write the lists", [await refused(visitor.from("message_hidden_for_me").select("message_id")), await refused(visitor.from("message_hidden_for_me").insert({ user_id: A, scope: "dm", message_id: D(1) }))], ["refused", "refused"]);
  await a.from("message_hidden_for_me").delete().eq("user_id", B);
  check("a member cannot clear another member's list", await hiddenOf(b), ["dm:5"]);
  await a.from("message_hidden_for_me").delete().eq("user_id", A).eq("message_id", D(5));
  check("a member can bring a message back to their own view", await hiddenOf(a), []);

  // ---- Groups ----
  const gid = val(await g.createGroup(a, "Three Minute Club", "", [B, C])).group_id;
  check("bob joins; cat stays invited", [st(await g.answerGroupInvite(b, gid, true)), val(await g.loadGroupMembers(a, gid)).map((m) => `${m.user_id.slice(0, 1)}:${m.status}`).sort()], ["ok", ["a:active", "b:active", "c:invited"]]);
  for (const text of ["ann fresh", "ann edit me (old)", "ann unsend me (old)"]) val(await g.sendGroupMessage(a, gid, text));
  // ---- Group delivery and read marks (before bob writes anything: sending also marks the group read for the sender) ----
  // The app's own rule (messageRules.ts) turns the recorded times into the mark drawn on the sender's newest message.
  const newest = Object.values(await byText(a, gid)).filter((x) => x.sender_id === A && x.kind === "text").map((x) => x.created_at).sort().at(-1)!;
  const mark = async (db: any) => groupReceipt(newest, val(await g.loadGroupReceipts(db, gid)));
  check("group: the answer names the one other current member, never the invited one", val(await g.loadGroupReceipts(a, gid)).map((r) => r.user_id), [B]);
  check("group: before the other member's device loads it, the message is only sent", await mark(a), "sent");
  check("group: loading the chats records delivery once", [val(await g.markGroupsDelivered(b)), val(await g.markGroupsDelivered(b))], [1, 0]);
  check("group: the sender now sees it delivered, not read", await mark(a), "delivered");
  val(await g.markGroupRead(b, gid));
  check("group: once the member opens the group the sender sees it read", await mark(a), "read");
  let marks: g.GroupReceiptRow[];
  await b.from("user_messaging_prefs").upsert({ user_id: B, read_receipts: false }, { onConflict: "user_id" });
  marks = val(await g.loadGroupReceipts(a, gid));
  check("group: a member who switched read receipts off shows as delivered only", [!!marks[0]?.delivered_at, marks[0]?.read_at], [true, null]);
  check("group: ...and no longer sees when others read", val(await g.loadGroupReceipts(b, gid)).map((r) => r.read_at), [null]);
  await b.from("user_messaging_prefs").upsert({ user_id: B, read_receipts: true }, { onConflict: "user_id" });
  check("group: an invited member, a stranger and a visitor learn nothing", [val(await g.loadGroupReceipts(c, gid)), val(await g.loadGroupReceipts(as("authenticated", id("d")), gid)), st(await g.loadGroupReceipts(visitor, gid))], [[], [], "unavailable"]);
  for (const text of ["bob fresh", "bob moderated (old)"]) val(await g.sendGroupMessage(b, gid, text));
  const m = await byText(a, gid);
  check("group: the sender edits a fresh message", st(await g.editGroupMessage(a, m["ann fresh"]!.id, "ann fresh (fixed)")), "ok");
  check("group: another member cannot edit it", st(await g.editGroupMessage(b, m["ann fresh"]!.id, "hijack")), "refused:rule");
  check("group: the sender unsends a fresh message", st(await g.deleteGroupMessage(b, m["bob fresh"]!.id)), "ok");
  check("group: an ordinary member cannot remove someone else's message", st(await g.deleteGroupMessage(b, m["ann unsend me (old)"]!.id)), "refused:rule");

  check("group: members can no longer read each other's read time, mute or archive choice from the membership list", [
    await refused(a.from("chat_group_members").select("last_read_at").eq("group_id", gid)), await refused(a.from("chat_group_members").select("last_delivered_at").eq("group_id", gid)),
    await refused(a.from("chat_group_members").select("muted,archived").eq("group_id", gid)), await refused(a.from("chat_group_members").select("*").eq("group_id", gid)),
  ], ["refused", "refused", "refused", "refused"]);
  check("group: the app's own member list, inbox and unread count still work", [val(await g.loadGroupMembers(a, gid)).length, val(await g.loadGroupInbox(b)).find((r) => r.group_id === gid)?.unread, val(await g.loadGroupInbox(c)).find((r) => r.group_id === gid)?.status], [3, 0, "invited"]);
  check("group: a member deletes a group message for themself; a stranger cannot", [
    await refused(b.from("message_hidden_for_me").insert({ user_id: B, scope: "group", message_id: m["ann fresh"]!.id })),
    await refused(c.from("message_hidden_for_me").insert({ user_id: C, scope: "group", message_id: m["ann fresh"]!.id })),
    (await byText(a, gid))["ann fresh (fixed)"]?.content,
  ], ["allowed", "refused", "ann fresh (fixed)"]);
} else if (phase === "late") {
  // Three minutes have passed since the messages were sent (run.sh moved the sent times).
  check("an earlier edit does not restart the three minutes: the edited message can no longer be edited", await rpc(a, "dm_edit", { _id: D(3), _content: "again" }), "refused: Messages can be edited for 3 minutes");
  check("...nor unsent", await rpc(a, "dm_unsend", { _id: D(3) }), "refused: Messages can be unsent for 3 minutes");
  check("...and it keeps the edited text with its Edited time", [(await dm(b, D(3))).content, !!(await dm(b, D(3))).edited_at], ["a minute old (fixed)", true]);
  const gid = await groupOf();
  const m = await byText(a, gid);
  check("group: a message sent 181 seconds ago can no longer be edited", st(await g.editGroupMessage(a, m["ann edit me (old)"]!.id, "too late")), "refused:too_late");
  check("group: ...or unsent by its sender, even the group owner", st(await g.deleteGroupMessage(a, m["ann unsend me (old)"]!.id)), "refused:unsend_too_late");
  check("group: ...and it is still there for everyone", (await byText(b, gid))["ann unsend me (old)"]?.deleted_at, null);
  check("group: the sender can still delete it for themself", await refused(a.from("message_hidden_for_me").insert({ user_id: A, scope: "group", message_id: m["ann unsend me (old)"]!.id })), "allowed");
  check("group: the owner can still remove another member's old message (moderation)", val(await g.deleteGroupMessage(a, m["bob moderated (old)"]!.id)), { ok: true, event: "removed" });
  check("group: a member cannot unsend their own old message", st(await g.deleteGroupMessage(b, (await byText(b, gid))["ann fresh (fixed)"]!.id)), "refused:rule");
} else if (phase === "closed") {
  check("after recovery: the earlier 15-minute edit rule is back", await rpc(a, "dm_edit", { _id: D(2), _content: "old one (edited after recovery)" }), "ok");
  check("after recovery: Delete for me is closed, not empty", await refused(b.from("message_hidden_for_me").select("message_id")), "refused");
  check("after recovery: delivery marks are closed", st(await g.loadGroupReceipts(a, await groupOf())), "unavailable");
  check("after recovery: group chats still work", val(await g.loadGroupMembers(a, await groupOf())).length, 3);
} else if (phase === "reopened") {
  check("after recovery is reversed: the three-minute rule applies again", await rpc(a, "dm_edit", { _id: D(5), _content: "too late" }), "refused: Messages can be edited for 3 minutes");
  check("after recovery is reversed: every hidden-message record is still there", [await hiddenOf(a), await hiddenOf(b)], [["group:" + (await byText(a, await groupOf()))["ann unsend me (old)"]!.id.slice(-1)], ["dm:5", "group:" + (await byText(a, await groupOf()))["ann fresh (fixed)"]!.id.slice(-1)].sort()]);
  check("after recovery is reversed: delivery marks answer again", val(await g.loadGroupReceipts(a, await groupOf())).length, 1);
}
console.log(failed ? `${failed} OF ${n} APP CHECKS FAILED (${phase})` : `ALL ${n} APP CHECKS PASSED (${phase})`);
process.exit(failed ? 1 : 0);
