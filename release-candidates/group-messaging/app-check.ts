// Runs the app's own Group Messaging code (src/lib/groupChat.ts, copied beside this file by run.sh) through a
// real data API in front of the throwaway database, signed in as invented members and as a visitor.
import { createHmac } from "node:crypto";
import { PostgrestClient } from "/dev-server/node_modules/@supabase/postgrest-js";
import * as g from "./groupChat";

const [url, secret, phase] = [process.env["API_URL"]!, process.env["JWT_SECRET"]!, process.env["PHASE"]!];
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function token(role: string, sub?: string) {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ role, ...(sub ? { sub } : {}), exp: Math.floor(Date.now() / 1000) + 900 }))}`;
  return `${body}.${b64(createHmac("sha256", secret).update(body).digest())}`;
}
const as = (role: string, sub?: string) => new PostgrestClient(url, { headers: { Authorization: `Bearer ${token(role, sub)}` } }) as unknown as g.GroupDb;
const id = (c: string) => `${c.repeat(8)}-0000-4000-8000-0000000000${c}${c}`;
const [A, B, C, D, E, F, G, H, S, O, X] = ["a", "b", "c", "d", "e", "f", "1", "2", "3", "9", "8"].map(id) as [string, string, string, string, string, string, string, string, string, string, string];
const [a, b, c, d, f, gg, s, o, x] = [A, B, C, D, F, G, S, O, X].map((u) => as("authenticated", u)) as [g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb, g.GroupDb];
const visitor = as("anon");
let failed = 0, n = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want); n++; if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} app ${String(n).padStart(3)}  ${name}${ok ? "" : ` -> got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
}
const st = (r: g.GroupResult<unknown>) => (r.status === "refused" ? `refused:${r.reason}` : r.status);
const val = <T,>(r: g.GroupResult<T>): T => { if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`); return r.value; };
const raw = async (q: PromiseLike<{ error: { code?: string; message?: string } | null; data: unknown }>) => { const r = await q; return r.error ? "refused" : Array.isArray(r.data) ? `rows:${r.data.length}` : "ok"; };

if (phase === "before") {
  check("before approval: the inbox answers unavailable, not empty", await g.loadGroupInbox(a), { status: "unavailable" });
  check("before approval: creating a group answers unavailable", st(await g.createGroup(a, "Card Night", "", [])), "unavailable");
  check("before approval: reading messages answers unavailable", st(await g.loadGroupMessages(a, id("0"))), "unavailable");
  check("before approval: sending answers unavailable", st(await g.sendGroupMessage(a, id("0"), "hi")), "unavailable");
} else if (phase === "closed") {
  check("after recovery: the inbox answers unavailable", await g.loadGroupInbox(b), { status: "unavailable" });
  check("after recovery: sending answers unavailable", st(await g.sendGroupMessage(b, id("0"), "hi")), "unavailable");
  check("after recovery: creating answers unavailable", st(await g.createGroup(b, "Again", "", [])), "unavailable");
} else if (phase === "reopened") {
  const inbox = val(await g.loadGroupInbox(b));
  const night = inbox.find((r) => r.name === "Card Night Crew");
  check("after recovery is reversed: the group is still in the owner's inbox", night?.role, "owner");
  check("after recovery is reversed: its messages are still there", val(await g.loadGroupMessages(b, night!.group_id)).length > 5, true);
} else {
  // --- Creating and invitations ---
  check("new member has no groups", await g.loadGroupInbox(a), { status: "ok", value: [] });
  check("visitor is refused", st(await g.loadGroupInbox(visitor)), "unavailable");
  check("visitor cannot create a group", st(await g.createGroup(visitor, "x", "", [])), "unavailable");
  check("suspended account cannot create a group", st(await g.createGroup(x, "Nope", "", [])), "refused:rule");
  check("a blank name is refused", st(await g.createGroup(a, "   ", "", [])), "refused:rule");
  check("a 61-character name is refused", st(await g.createGroup(a, "n".repeat(61), "", [])), "refused:rule");
  const made = val(await g.createGroup(a, "Card Night", "Weekly pulls", [B, C, E, A, B]));
  const gid = made.group_id;
  check("creator invites two; the member who blocked them and they themself are skipped without saying why", [made.invited, made.skipped.map((k) => k.reason).sort()], [2, ["self", "unavailable"]]);
  const mine = val(await g.loadGroupInbox(a))[0]!;
  check("creator is the owner of an active group with one member so far", [mine.role, mine.status, mine.member_count, mine.name], ["owner", "active", 1, "Card Night"]);
  const invite = val(await g.loadGroupInbox(b))[0]!;
  check("invited member sees the invitation with the group's name and none of its messages", [invite.status, invite.name, invite.last_message, invite.unread, invite.invited_by], ["invited", "Card Night", null, 0, A]);
  check("invited member cannot read messages yet", val(await g.loadGroupMessages(b, gid)), []);
  check("invited member cannot post yet", st(await g.sendGroupMessage(b, gid, "hi")), "refused:rule");
  check("invited member sees only their own member row", val(await g.loadGroupMembers(b, gid)).map((m) => m.user_id), [B]);
  check("blocked-out member has no invitation", val(await g.loadGroupInbox(as("authenticated", E))), []);
  check("stranger cannot see the group", await g.loadGroup(s, gid), { status: "ok", value: null });
  check("stranger reads no messages", val(await g.loadGroupMessages(s, gid)), []);
  check("stranger reads no members", val(await g.loadGroupMembers(s, gid)), []);
  check("stranger cannot post", st(await g.sendGroupMessage(s, gid, "let me in")), "refused:rule");
  check("stranger cannot invite themself", st(await g.inviteToGroup(s, gid, S)), "refused:rule");
  check("stranger cannot accept an invitation they do not have", st(await g.answerGroupInvite(s, gid, true)), "refused:rule");
  check("invited member accepts", st(await g.answerGroupInvite(b, gid, true)), "ok");
  check("accepting twice is refused", st(await g.answerGroupInvite(b, gid, true)), "refused:rule");
  check("new member now reads the group's notices", val(await g.loadGroupMessages(b, gid)).map((m) => `${m.sender_username} ${m.content}`), ["ann created the group", "bob joined the group"]);
  check("other invited member declines", st(await g.answerGroupInvite(c, gid, false)), "ok");
  check("declined member no longer has it in their inbox", val(await g.loadGroupInbox(c)), []);
  check("someone who declined is not asked again within a day", st(await g.inviteToGroup(a, gid, C)), "refused:unavailable");
  check("ordinary member cannot invite", st(await g.inviteToGroup(b, gid, D)), "refused:rule");
  check("owner invites another member", st(await g.inviteToGroup(a, gid, D)), "ok");
  check("inviting them again says already invited", st(await g.inviteToGroup(a, gid, D)), "refused:already_invited");
  check("they accept", st(await g.answerGroupInvite(d, gid, true)), "ok");
  check("inviting a current member says already a member", st(await g.inviteToGroup(a, gid, D)), "refused:already_member");

  // --- Who may add me ---
  check("member chooses that nobody may add them", await g.saveGroupAddChoice(f, F, "nobody"), { status: "ok", value: "nobody" });
  check("the choice reads back", await g.loadGroupAddChoice(f, F), { status: "ok", value: "nobody" });
  check("another member cannot change that choice", st(await g.saveGroupAddChoice(b, F, "everyone")), "refused:rule");
  check("another member cannot read that choice (default shown)", await g.loadGroupAddChoice(b, F), { status: "ok", value: "everyone" });
  check("an unknown choice is refused before sending", st(await g.saveGroupAddChoice(f, F, "friends" as g.GroupAddChoice)), "refused:rule");
  check("two more members set their choices", [st(await g.saveGroupAddChoice(gg, G, "following")), st(await g.saveGroupAddChoice(as("authenticated", H), H, "mutual"))], ["ok", "ok"]);
  check("a member who chose nobody cannot be invited", st(await g.inviteToGroup(a, gid, F)), "refused:unavailable");
  check("'people I follow': a member who follows the inviter can be invited", st(await g.inviteToGroup(a, gid, G)), "ok");
  check("'mutual': not invited when the inviter does not follow them back", st(await g.inviteToGroup(a, gid, H)), "refused:unavailable");
  check("the invited follower joins", st(await g.answerGroupInvite(gg, gid, true)), "ok");

  // --- Messages ---
  const hello = val(await g.sendGroupMessage(a, gid, "  hello @bob and @nobodyhere  ")).id;
  let msgs = val(await g.loadGroupMessages(b, gid));
  const got = msgs.find((m) => m.id === hello)!;
  check("message is trimmed, signed with the sender's real name, and mentions only real members", [got.content, got.sender_username, got.kind, got.mentions], ["hello @bob and @nobodyhere", "ann", "text", [B]]);
  check("an empty message is refused", st(await g.sendGroupMessage(b, gid, "   ")), "refused:rule");
  check("a 2001-character message is refused", st(await g.sendGroupMessage(b, gid, "x".repeat(2001))), "refused:rule");
  const reply = val(await g.sendGroupMessage(b, gid, "hi ann", hello)).id;
  check("a reply points at the message it answers", val(await g.loadGroupMessages(a, gid)).find((m) => m.id === reply)?.reply_to_id, hello);
  const other = val(await g.createGroup(d, "Side Room", "", []));
  const elsewhere = val(await g.sendGroupMessage(d, other.group_id, "private to the side room")).id;
  check("a reply to a message from another group is refused", st(await g.sendGroupMessage(b, gid, "sneaky", elsewhere)), "refused:rule");
  check("a member of one group cannot read another group's messages", val(await g.loadGroupMessages(b, other.group_id)), []);
  const shared = val(await g.sendGroupMessage(b, gid, "look at this", null, { type: "listing", id: "95ec39b9-a2f9-4281-90d8-78e89ec3d646", extra: "x" } as g.GroupShare)).id;
  const sharedRow = val(await g.loadGroupMessages(a, gid)).find((m) => m.id === shared)!;
  check("sharing a platform item keeps only its kind and id", [sharedRow.kind, sharedRow.share], ["share", { id: "95ec39b9-a2f9-4281-90d8-78e89ec3d646", type: "listing" }]);
  check("sharing an unknown kind of item is refused", st(await g.sendGroupMessage(b, gid, "x", null, { type: "order", id: "1" })), "refused:rule");
  check("unread count for a member who has not opened the group", val(await g.loadGroupInbox(d)).find((r) => r.group_id === gid)?.unread, 3);
  check("opening the group clears it", [st(await g.markGroupRead(d, gid)), val(await g.loadGroupInbox(d)).find((r) => r.group_id === gid)?.unread], ["ok", 0]);

  check("member edits their own message", st(await g.editGroupMessage(b, reply, "hi ann!")), "ok");
  const edited = val(await g.loadGroupMessages(a, gid)).find((m) => m.id === reply)!;
  check("the edit shows with an edited mark", [edited.content, edited.edited_at !== null], ["hi ann!", true]);
  check("member cannot edit someone else's message", st(await g.editGroupMessage(b, hello, "changed")), "refused:rule");
  check("owner cannot edit a member's message either", st(await g.editGroupMessage(a, reply, "changed")), "refused:rule");
  check("member reacts", st(await g.reactToGroupMessage(b, hello, "👍", true)), "ok");
  check("reacting twice with the same emoji keeps one", [st(await g.reactToGroupMessage(b, hello, "👍", true)), val(await g.loadGroupReactions(a, gid)).length], ["ok", 1]);
  check("stranger cannot react", st(await g.reactToGroupMessage(s, hello, "👍", true)), "refused:rule");
  check("stranger reads no reactions", val(await g.loadGroupReactions(s, gid)), []);
  check("member removes their reaction", [st(await g.reactToGroupMessage(b, hello, "👍", false)), val(await g.loadGroupReactions(a, gid)).length], ["ok", 0]);
  check("ordinary member cannot pin", st(await g.pinGroupMessage(b, hello, true)), "refused:rule");
  check("owner pins a message", [st(await g.pinGroupMessage(a, hello, true)), val(await g.loadPinnedGroupMessages(d, gid)).map((m) => m.id)], ["ok", [hello]]);
  check("owner unpins it", [st(await g.pinGroupMessage(a, hello, false)), val(await g.loadPinnedGroupMessages(d, gid)).length], ["ok", 0]);
  const mineD = val(await g.sendGroupMessage(d, gid, "oops wrong chat")).id;
  check("member unsends their own message", val(await g.deleteGroupMessage(d, mineD)).event, "unsent");
  const gone = val(await g.loadGroupMessages(a, gid)).find((m) => m.id === mineD)!;
  check("others see it as removed, with no text left", [gone.content, gone.deleted_at !== null], ["", true]);
  check("ordinary member cannot remove someone else's message", st(await g.deleteGroupMessage(b, hello)), "refused:rule");
  check("owner removes a member's message", val(await g.deleteGroupMessage(a, reply)).event, "removed");
  check("a group notice cannot be removed", st(await g.deleteGroupMessage(a, val(await g.loadGroupMessages(a, gid))[0]!.id)), "refused:rule");
  check("a removed message cannot be edited back", st(await g.editGroupMessage(b, reply, "back")), "refused:rule");

  // --- Writing around the steps is refused ---
  const pc = b as unknown as PostgrestClient;
  check("member cannot write a message row directly", await raw(pc.from("chat_group_messages").insert({ group_id: gid, sender_id: A, sender_username: "ann", content: "forged" })), "refused");
  check("member cannot rewrite a message row directly", await raw(pc.from("chat_group_messages").update({ content: "forged" }).eq("id", hello)), "refused");
  check("member cannot delete a message row directly", await raw(pc.from("chat_group_messages").delete().eq("id", hello)), "refused");
  check("member cannot make themself owner directly", await raw(pc.from("chat_group_members").update({ role: "owner" }).eq("group_id", gid).eq("user_id", B)), "refused");
  check("member cannot add a member row directly", await raw(pc.from("chat_group_members").insert({ group_id: gid, user_id: S, status: "active" })), "refused");
  check("member cannot take the group directly", await raw(pc.from("chat_groups").update({ owner_id: B }).eq("id", gid)), "refused");
  check("member cannot read what messages said before they were changed", await raw(pc.from("chat_group_message_history").select("*")), "refused");
  check("member cannot change the group size setting directly", await raw(pc.from("chat_group_config").update({ member_limit: 500 }).eq("id", true)), "refused");
  check("member cannot add a reaction row for someone else", await raw(pc.from("chat_group_reactions").insert({ message_id: hello, user_id: A, emoji: "🔥", group_id: gid })), "refused");

  // --- Roles, removal, ownership ---
  check("ordinary member cannot edit the group", st(await g.updateGroup(b, gid, "Mine now", "")), "refused:rule");
  check("ordinary member cannot remove anyone", st(await g.removeGroupMember(b, gid, D)), "refused:rule");
  check("ordinary member cannot make administrators", st(await g.setGroupRole(b, gid, B, "admin")), "refused:rule");
  check("owner makes a member an administrator", st(await g.setGroupRole(a, gid, B, "admin")), "ok");
  check("administrator edits the group", [st(await g.updateGroup(b, gid, "Card Night Crew", "Weekly pulls and trades")), val(await g.loadGroup(d, gid))?.name], ["ok", "Card Night Crew"]);
  check("administrator cannot make administrators", st(await g.setGroupRole(b, gid, D, "admin")), "refused:rule");
  check("administrator cannot remove the owner", st(await g.removeGroupMember(b, gid, A)), "refused:rule");
  check("administrator cannot take ownership", st(await g.transferGroup(b, gid, B)), "refused:rule");
  check("administrator removes an ordinary member", st(await g.removeGroupMember(b, gid, D)), "ok");
  check("removed member loses the group", val(await g.loadGroupInbox(d)).some((r) => r.group_id === gid), false);
  check("removed member reads no messages", val(await g.loadGroupMessages(d, gid)), []);
  check("removed member cannot post", st(await g.sendGroupMessage(d, gid, "still here?")), "refused:rule");
  check("owner cannot leave while others remain", st(await g.leaveGroup(a, gid)), "refused:transfer_first");
  check("ownership cannot go to someone outside the group", st(await g.transferGroup(a, gid, S)), "refused:not_member");
  check("owner hands the group to the administrator", st(await g.transferGroup(a, gid, B)), "ok");
  check("roles after the handover", val(await g.loadGroupMembers(b, gid)).map((m) => `${m.user_id === A ? "ann" : m.user_id === B ? "bob" : "gil"}:${m.role}`).sort(), ["ann:admin", "bob:owner", "gil:member"]);
  check("former owner can no longer change administrators", st(await g.setGroupRole(a, gid, G, "admin")), "refused:rule");
  check("former owner leaves", st(await g.leaveGroup(a, gid)), "ok");
  check("after leaving, the group and its messages are out of reach", [val(await g.loadGroupInbox(a)).length, val(await g.loadGroupMessages(a, gid)).length, st(await g.sendGroupMessage(a, gid, "bye"))], [0, 0, "refused:rule"]);

  // --- Preferences ---
  check("member mutes and archives the group for themself only", [st(await g.setGroupPrefs(gg, gid, { muted: true, archived: true })), (({ muted, archived }) => [muted, archived])(val(await g.loadGroupInbox(gg))[0]!), val(await g.loadGroupInbox(b)).find((r) => r.group_id === gid)?.muted], ["ok", [true, true], false]);
  check("stranger cannot set preferences on the group", st(await g.setGroupPrefs(s, gid, { muted: true })), "refused:rule");

  // --- Group size, set by the platform Owner only ---
  check("the limit starts at 50", await g.loadGroupMemberLimit(b), { status: "ok", value: 50 });
  check("a member cannot change the limit", st(await g.setGroupMemberLimit(b, 500)), "refused:rule");
  check("the platform Owner lowers it to 3", st(await g.setGroupMemberLimit(o, 3)), "ok");
  check("lowering it removes nobody", val(await g.loadGroupMembers(b, gid)).length, 2);
  check("the group takes one more invitation, then is full", [st(await g.inviteToGroup(b, gid, S)), st(await g.inviteToGroup(b, gid, O))], ["ok", "refused:group_full"]);
  check("an impossible limit is refused", st(await g.setGroupMemberLimit(o, 1)), "refused:rule");
  check("the platform Owner restores 50", [st(await g.setGroupMemberLimit(o, 50)), await g.loadGroupMemberLimit(b)], ["ok", { status: "ok", value: 50 }]);
  check("owner withdraws the open invitation", [st(await g.removeGroupMember(b, gid, S)), val(await g.loadGroupInbox(s)).length], ["ok", 0]);

  // --- Flooding and closing ---
  const sends: string[] = [];
  for (let i = 0; i < 21; i++) sends.push(st(await g.sendGroupMessage(gg, gid, `spam ${i}`)));
  check("the 21st message inside half a minute is held back", [sends.filter((r) => r === "ok").length, sends[20]], [20, "refused:slow_down"]);
  check("the last person leaving closes the group", val(await g.leaveGroup(d, other.group_id)), { ok: true, closed: true });
  check("a closed group is gone from the inbox and takes no more messages", [val(await g.loadGroupInbox(d)).length, st(await g.sendGroupMessage(d, other.group_id, "anyone?"))], [0, "refused:rule"]);
}
console.log(failed ? `${failed} OF ${n} APP CHECKS FAILED (${phase})` : `ALL ${n} APP CHECKS PASSED (${phase})`);
process.exit(failed ? 1 : 0);
