import { describe, expect, it } from "vitest";
import { applyMention, mentionQuery, rankMentions } from "@/lib/liveMentions";
import { quickMessageProblem, QUICK_MESSAGE_MAX } from "@/lib/quickMessage";

const p = (id: string, username: string) => ({ id, username });

describe("@ suggestions in live chat", () => {
  it("opens only for an @ being typed at the end, never for an email address", () => {
    expect(mentionQuery("hey @jo")).toBe("jo");
    expect(mentionQuery("@")).toBe("");
    expect(mentionQuery("mail me a@b")).toBeNull();
    expect(mentionQuery("hey @jo there")).toBeNull();
  });
  it("lists people in the live first, then people you follow, then other members", () => {
    const out = rankMentions("j", {
      live: [p("1", "jane")], following: [p("2", "john")], members: [p("3", "jim")],
    }, { selfId: "me" });
    expect(out.map((s) => [s.group, s.person.username])).toEqual([["live", "jane"], ["following", "john"], ["members", "jim"]]);
  });
  it("shows the people in the live and the people you follow as soon as @ is typed", () => {
    const out = rankMentions("", { live: [p("1", "jane")], following: [p("2", "john")], members: [] }, { selfId: "me" });
    expect(out.map((s) => s.person.username)).toEqual(["jane", "john"]);
  });
  it("shows each person once, in their first group", () => {
    const out = rankMentions("ja", { live: [p("1", "jane")], following: [p("1", "jane")], members: [p("1", "jane")] }, {});
    expect(out).toEqual([{ group: "live", person: p("1", "jane") }]);
  });
  it("never suggests yourself, a blocked member or a removed member", () => {
    const out = rankMentions("", { live: [p("me", "myself"), p("b", "blocked"), p("ok", "okay")], following: [], members: [] }, { selfId: "me", hidden: new Set(["b"]) });
    expect(out.map((s) => s.person.username)).toEqual(["okay"]);
  });
  it("puts names that start with the typed letters before names that only contain them, and stops at the limit", () => {
    const live = [p("1", "bigjoe"), p("2", "joey"), p("3", "joanna")];
    expect(rankMentions("jo", { live, following: [], members: [] }, {}).map((s) => s.person.username)).toEqual(["joey", "joanna", "bigjoe"]);
    expect(rankMentions("jo", { live, following: [], members: [] }, {}, 2)).toHaveLength(2);
  });
  it("replaces the half-typed name with the chosen one", () => {
    expect(applyMention("hey @jo", "john_doe")).toBe("hey @john_doe ");
  });
});

describe("quick private message from a show", () => {
  it("refuses guests, yourself, empty and overlong messages before anything is sent", () => {
    expect(quickMessageProblem("hi", undefined, "b")).toBe("Sign in to send a message.");
    expect(quickMessageProblem("hi", "a", "a")).toBe("You can't message yourself.");
    expect(quickMessageProblem("   ", "a", "b")).toBe("Write a message first.");
    expect(quickMessageProblem("x".repeat(QUICK_MESSAGE_MAX + 1), "a", "b")).toContain("under 500");
    expect(quickMessageProblem("hello", "a", "b")).toBeNull();
  });
});
