import { describe, expect, it } from "vitest";
import { chatCounts, chatMatches, chatPreview, groupListName, listTime, mergeChats } from "./unifiedInbox";
import type { InboxThread } from "./inbox";
import type { GroupSummary } from "./groupChat";

const dm = (uid: string, at: string, over: Partial<InboxThread> = {}): InboxThread => ({ uid, msg: { content: `hi from ${uid}`, created_at: at }, profile: { username: uid }, unread: 0, muted: false, pending: false, ...over });
const group = (id: string, at: string | null, over: Partial<GroupSummary> = {}): GroupSummary => ({
  group_id: id, name: id, description: "", role: "member", status: "active", muted: false, archived: false, invited_by: null, member_count: 3,
  last_message_at: at, last_message: "hello all", last_sender: "ann", unread: 0, ...over,
});

describe("one Chats list for private and group conversations", () => {
  it("lists both kinds together, newest activity first", () => {
    const rows = mergeChats([dm("MeekM", "2026-12-15T10:00:00Z"), dm("TheOnePieceShop", "2026-12-13T10:00:00Z")],
      [group("Hello Girls", "2026-12-14T10:00:00Z"), group("PullBid Team", "2026-12-12T10:00:00Z")]);
    expect(rows.map((r) => (r.kind === "dm" ? `@${r.thread.uid}` : groupListName(r.group.name)))).toEqual(["@MeekM", "Hello Girls (Group)", "@TheOnePieceShop", "PullBid Team (Group)"]);
  });
  it("names every group with (Group) after its name", () => {
    expect(groupListName("Hello Girls")).toBe("Hello Girls (Group)");
  });
  it("keeps invitations out of Chats and archived groups out of the main list", () => {
    const groups = [group("joined", "2026-12-14T10:00:00Z"), group("invite", "2026-12-15T10:00:00Z", { status: "invited" }), group("old", "2026-12-15T11:00:00Z", { archived: true })];
    expect(mergeChats([], groups).map((r) => r.key)).toEqual(["group:joined"]);
    expect(mergeChats([dm("a", "2026-12-15T10:00:00Z")], groups, true).map((r) => r.key)).toEqual(["group:old"]);
  });
  it("puts the sender's name in a group preview and never shows an unsent message", () => {
    const [g] = mergeChats([], [group("g", "2026-12-14T10:00:00Z")]);
    expect(chatPreview(g!, "unsent")).toBe("@ann: hello all");
    const [gone] = mergeChats([], [group("g", "2026-12-14T10:00:00Z", { last_message: "" })]);
    expect(chatPreview(gone!, "unsent")).toBe("unsent");
    const [d] = mergeChats([dm("a", "2026-12-14T10:00:00Z", { msg: { content: "secret", created_at: "2026-12-14T10:00:00Z", deleted_at: "2026-12-14T10:01:00Z" } })], []);
    expect(chatPreview(d!, "unsent")).toBe("unsent");
  });
  it("searches private and group conversations together", () => {
    const rows = mergeChats([dm("MeekM", "2026-12-15T10:00:00Z")], [group("Hello Girls", "2026-12-14T10:00:00Z")]);
    expect(rows.filter((r) => chatMatches(r, "@meek")).map((r) => r.key)).toEqual(["dm:MeekM"]);
    expect(rows.filter((r) => chatMatches(r, "girls")).map((r) => r.key)).toEqual(["group:Hello Girls"]);
    expect(rows.filter((r) => chatMatches(r, "h")).length).toBe(2);
  });
});

describe("Chats and Requests counters", () => {
  it("adds unread private and group messages into Chats, and requests plus invitations into Requests", () => {
    expect(chatCounts({ dm: 4, groups: 3, requests: 1, invitations: 1 })).toEqual({ chats: 7, requests: 2 });
  });
  it("is never negative or broken, so a counter at zero can be hidden", () => {
    expect(chatCounts({ dm: -2, groups: Number.NaN, requests: 0, invitations: -1 })).toEqual({ chats: 0, requests: 0 });
  });
});

describe("latest activity time in the list", () => {
  const now = new Date(2026, 11, 15, 12, 0, 0);
  it("shows the clock time today and a date for older activity", () => {
    expect(listTime(new Date(2026, 11, 15, 9, 5).toISOString(), now, "en-US")).toBe("9:05 AM");
    expect(listTime(new Date(2026, 11, 13, 9, 5).toISOString(), now, "en-US")).toBe("Sun");
    expect(listTime(new Date(2026, 10, 2, 9, 5).toISOString(), now, "en-US")).toBe("Nov 2");
    expect(listTime(new Date(2025, 10, 2, 9, 5).toISOString(), now, "en-US")).toBe("Nov 2, 2025");
    expect(listTime(null, now)).toBe("");
  });
});
