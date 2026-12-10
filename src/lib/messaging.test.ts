import { describe, expect, it } from "vitest";
import {
  showsInChats, isMutualFollow, requestState, requestAnswered,
  attachmentProblem, canEdit, eventChannelOn, isEmojiOnly, lastActiveLabel, mentionedUsernames,
  outsideLinks, privateShowPhotoAllowed, receiptState, sniffMatches,
} from "./messaging";

describe("messaging rules", () => {
  it("recognises emoji-only messages", () => {
    expect(isEmojiOnly("🔥🔥")).toBe(true);
    expect(isEmojiOnly("👍🏽")).toBe(true);
    expect(isEmojiOnly("nice 🔥")).toBe(false);
    expect(isEmojiOnly("123")).toBe(false);
    expect(isEmojiOnly("")).toBe(false);
  });

  it("never shows read unless the database recorded a read time", () => {
    expect(receiptState({ read: true, read_at: null, delivered_at: "2026-01-01" })).toBe("delivered");
    expect(receiptState({ read: true, read_at: "2026-01-01" })).toBe("read");
    expect(receiptState({ read: false })).toBe("sent");
    expect(receiptState({ _optimistic: true })).toBe("sending");
  });

  it("limits attachments to photos, videos and PDFs within size limits", () => {
    expect(attachmentProblem({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(attachmentProblem({ type: "application/pdf", size: 5_000_000 })).toBeNull();
    expect(attachmentProblem({ type: "video/mp4", size: 49 * 1024 * 1024 })).toBeNull();
    expect(attachmentProblem({ type: "application/x-msdownload", size: 1000 })).toMatch(/can't be sent/);
    expect(attachmentProblem({ type: "application/zip", size: 1000 })).toMatch(/can't be sent/);
    expect(attachmentProblem({ type: "image/svg+xml", size: 1000 })).toMatch(/can't be sent/);
    expect(attachmentProblem({ type: "image/png", size: 11 * 1024 * 1024 })).toMatch(/Too large/);
    expect(attachmentProblem({ type: "video/mp4", size: 51 * 1024 * 1024 })).toMatch(/Too large/);
    expect(attachmentProblem({ type: "video/mp4", size: 1000 }, ["image"])).toMatch(/can't be sent/);
  });

  it("refuses a file whose contents do not match its declared type", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const pdf = new TextEncoder().encode("%PDF-1.7 ....");
    expect(sniffMatches("image/jpeg", jpeg)).toBe(true);
    expect(sniffMatches("image/png", jpeg)).toBe(false);
    expect(sniffMatches("image/jpeg", exe)).toBe(false);
    expect(sniffMatches("application/pdf", pdf)).toBe(true);
  });

  it("flags links to other sites but not PullBid Live links", () => {
    expect(outsideLinks("see https://pullbidlive.com/market/1 and www.pullbidlive.com")).toEqual([]);
    expect(outsideLinks("go to http://evil.example/login now")).toEqual(["http://evil.example/login"]);
    expect(outsideLinks("https://pullbidlive.com.evil.example/x")).toHaveLength(1);
  });

  it("allows edits for three minutes from the sent time, on text only", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    expect(canEdit({ created_at: "2026-12-05T11:57:01Z" }, now)).toBe(true);
    expect(canEdit({ created_at: "2026-12-05T11:57:00Z" }, now)).toBe(false);
    expect(canEdit({ created_at: "2026-12-05T11:59:00Z", kind: "voice" }, now)).toBe(false);
    expect(canEdit({ created_at: "2026-12-05T11:59:00Z", deleted_at: "2026-12-05T11:59:30Z" }, now)).toBe(false);
  });

  it("defaults push on and email/SMS off until the member chooses", () => {
    expect(eventChannelOn({}, "dm", "push")).toBe(true);
    expect(eventChannelOn(null, "dm", "email")).toBe(false);
    expect(eventChannelOn(null, "dm", "sms")).toBe(false);
    expect(eventChannelOn({ dm: { push: false, sms: true } }, "dm", "push")).toBe(false);
    expect(eventChannelOn({ dm: { push: false, sms: true } }, "dm", "sms")).toBe(true);
    expect(eventChannelOn({ dm: { push: false } }, "mention", "push")).toBe(true);
  });

  it("finds at most five mentions and ignores email addresses", () => {
    expect(mentionedUsernames("hi @Alice and @bob_2, mail me a@b.com")).toEqual(["alice", "bob_2"]);
    expect(mentionedUsernames("@a1 @a2 @a3 @a4 @a5 @a6")).toHaveLength(5);
  });

  it("shows online or last active", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    expect(lastActiveLabel({ online: true, last_active_at: "2026-12-05T11:59:00Z" }, now)).toBe("Online");
    expect(lastActiveLabel({ online: false, last_active_at: "2026-12-05T11:00:00Z" }, now)).toBe("Active 1h ago");
    expect(lastActiveLabel(null, now)).toBeNull();
  });

  it("opens a private show's chat photo only for its host or an admitted co-host while live", () => {
    const show = { is_private: true, seller_id: "host", status: "live", is_active: true };
    expect(privateShowPhotoAllowed(show, null, false)).toBe(false);
    expect(privateShowPhotoAllowed(show, "outsider", false)).toBe(false);
    expect(privateShowPhotoAllowed(show, "host", false)).toBe(true);
    expect(privateShowPhotoAllowed(show, "cohost", true)).toBe(true);
    expect(privateShowPhotoAllowed({ ...show, status: "ended", is_active: false }, "cohost", true)).toBe(false);
    expect(privateShowPhotoAllowed({ ...show, status: "ended", is_active: false }, "host", false)).toBe(true);
    expect(privateShowPhotoAllowed({ ...show, is_private: false }, null, false)).toBe(true);
    expect(privateShowPhotoAllowed(null, "host", false)).toBe(false);
  });

  it("lists a conversation in Chats when accepted, about an order, or while my own request is waiting", () => {
    const none = { accepted: false, aboutOrder: false, iSentPendingRequest: false };
    expect(showsInChats({ ...none, iSentPendingRequest: true })).toBe(true);
    expect(showsInChats({ ...none, accepted: true })).toBe(true);
    expect(showsInChats({ ...none, aboutOrder: true })).toBe(true);
    // A request someone else sent me stays under Requests until I accept it.
    expect(showsInChats(none)).toBe(false);
    // Messages the database let through without any request (staff, order partners) are listed for both people.
    expect(showsInChats({ ...none, noRequestOnRecord: true })).toBe(true);
    expect(showsInChats({ ...none, noRequestOnRecord: false })).toBe(false);
  });
});

describe("members who follow each other need no message request", () => {
  const me = "me", them = "them";
  it("counts a follow in both directions only", () => {
    expect(isMutualFollow([{ follower_id: me, followee_id: them }, { follower_id: them, followee_id: me }], me, them)).toBe(true);
    expect(isMutualFollow([{ follower_id: me, followee_id: them }], me, them)).toBe(false);
    expect(isMutualFollow([{ follower_id: them, followee_id: me }], me, them)).toBe(false);
    expect(isMutualFollow([{ follower_id: me, followee_id: "x" }, { follower_id: them, followee_id: me }], me, them)).toBe(false);
  });
  it("accepts a waiting request from a mutual follower instead of asking", () => {
    expect(requestState({ status: "pending", sender_id: them }, me, true)).toEqual({ canSend: true, waiting: false, acceptNow: true });
  });
  it("still asks when the two do not follow each other", () => {
    expect(requestState({ status: "pending", sender_id: them }, me, false)).toEqual({ canSend: false, waiting: false, acceptNow: false });
    expect(requestState({ status: "pending", sender_id: me }, me, false)).toEqual({ canSend: true, waiting: true, acceptNow: false });
  });
  it("never shows a mutual follower their message as waiting", () => {
    expect(requestState({ status: "pending", sender_id: me }, me, true)).toEqual({ canSend: true, waiting: false, acceptNow: false });
  });
  it("keeps a declined request declined even between mutual followers", () => {
    expect(requestState({ status: "declined", sender_id: them }, me, true).canSend).toBe(false);
    expect(requestState({ status: "declined", sender_id: me }, me, true).canSend).toBe(false);
  });
  it("lets anyone write when nothing or an accepted request exists", () => {
    expect(requestState(null, me, false).canSend).toBe(true);
    expect(requestState({ status: "accepted", sender_id: them }, me, false)).toEqual({ canSend: true, waiting: false, acceptNow: false });
  });
  it("treats a request as answered once its recipient has written to the sender", () => {
    const req = { sender_id: me, recipient_id: them };
    expect(requestAnswered(req, [{ sender_id: them, recipient_id: me }])).toBe(true);
    expect(requestAnswered(req, [{ sender_id: me, recipient_id: them }])).toBe(false);
    expect(requestAnswered(req, [{ sender_id: them, recipient_id: "someone-else" }])).toBe(false);
    expect(requestAnswered(req, [])).toBe(false);
  });
});
