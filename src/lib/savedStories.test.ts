import { describe, expect, it } from "vitest";
import { DEFAULT_STORY_SAVING, showsInArchive, storyAfterExpiry } from "./savedStories";

const past = new Date(Date.now() - 3_600_000).toISOString(), future = new Date(Date.now() + 3_600_000).toISOString();

describe("saved stories", () => {
  it("keeps the private archive on and the profile off unless the member chooses otherwise", () => {
    expect(DEFAULT_STORY_SAVING).toEqual({ keepInArchive: true, saveToProfile: false });
  });
  it("with both choices off a Story simply ends after 24 hours", () => {
    expect(storyAfterExpiry({ keepInArchive: false, saveToProfile: false })).toBe("ends");
    expect(showsInArchive({ expires_at: past, keep_in_archive: false })).toBe(false);
  });
  it("the two choices are independent", () => {
    expect(storyAfterExpiry({ keepInArchive: true, saveToProfile: false })).toBe("archive");
    expect(storyAfterExpiry({ keepInArchive: false, saveToProfile: true })).toBe("profile");
    expect(storyAfterExpiry({ keepInArchive: true, saveToProfile: true })).toBe("profile-and-archive");
  });
  it("a live Story is always listed for its owner, and older Stories stay archived by default", () => {
    expect(showsInArchive({ expires_at: future, keep_in_archive: false })).toBe(true);
    expect(showsInArchive({ expires_at: past, keep_in_archive: true })).toBe(true);
    expect(showsInArchive({ expires_at: past })).toBe(true);
  });
});
