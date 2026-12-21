import { describe, expect, it } from "vitest";
import { liveChatRole, moderatorGrantRow, moderatorWarningText, promotionProblem } from "@/lib/liveModerators";

describe("live show moderators", () => {
  it("saves a promotion with the show's host and a manual grant, as the database requires", () => {
    expect(moderatorGrantRow("show", "host", { id: "member", username: "timmy013120" })).toEqual({
      stream_id: "show", host_id: "host", mod_user_id: "member", mod_username: "timmy013120", grant_source: "manual",
    });
  });

  it("gives a promoted watcher the MOD badge and the host the HOST badge", () => {
    const mods = new Set(["member"]);
    expect(liveChatRole("member", "host", mods)).toBe("mod");
    expect(liveChatRole("host", "host", mods)).toBe("host");
    expect(liveChatRole("buyer", "host", mods)).toBeNull();
    expect(liveChatRole(null, "host", mods)).toBeNull();
  });

  it("never shows the host as a moderator, even when listed as one", () => {
    expect(liveChatRole("host", "host", new Set(["host"]))).toBe("host");
  });

  it("removes the badge once the member is no longer a moderator", () => {
    expect(liveChatRole("member", "host", new Set())).toBeNull();
  });

  it("addresses the warning to the member", () => {
    expect(moderatorWarningText("johndoe")).toContain("@johndoe");
  });

  it("reports a refused promotion instead of claiming success", () => {
    expect(promotionProblem(null)).toBeNull();
    expect(promotionProblem({ code: "23505" })).toBe("That member is already on this show's team.");
    expect(promotionProblem({ message: "refused" })).toBe("refused");
  });
});
