import { describe, expect, it } from "vitest";
import { ARCHIVE_FOLDERS, canOpenArchive, easternDayBounds, easternStamp } from "@/lib/contentArchiveAdmin";

describe("Content Archive access", () => {
  it("opens only for the Owner and Admins", () => {
    expect(canOpenArchive(["owner"])).toBe(true);
    expect(canOpenArchive(["admin"])).toBe(true);
    expect(canOpenArchive(["moderator", "support", "user"])).toBe(false);
    expect(canOpenArchive([])).toBe(false);
  });
  it("lists every requested folder", () => {
    const labels = ARCHIVE_FOLDERS.map((f) => f.label);
    for (const l of ["Removed Posts", "Removed Profile Posts", "Removed Photos", "Removed Videos", "Removed Reels", "Removed Stories", "Removed Comments", "Removed Messages", "Removed Profile Photos", "Removed Cover Photos", "Edited Content History", "Restored Content", "Moderation Actions"]) expect(labels).toContain(l);
  });
});
describe("Content Archive Eastern Time", () => {
  it("shows exact ET with the right winter and summer label", () => {
    expect(easternStamp("2026-12-06T21:09:00Z")).toMatch(/Dec 06, 2026, 04:09:00 PM EST/);
    expect(easternStamp("2026-07-04T16:00:00Z")).toMatch(/Jul 04, 2026, 12:00:00 PM EDT/);
    expect(easternStamp(null)).toBe("—");
  });
  it("bounds a picked day by Eastern midnight", () => {
    expect(easternDayBounds("2026-12-06", false)).toBe("2026-12-06T05:00:00.000Z");
    expect(easternDayBounds("2026-12-06", true)).toBe("2026-12-07T05:00:00.000Z");
    expect(easternDayBounds("2026-07-04", false)).toBe("2026-07-04T04:00:00.000Z");
    expect(easternDayBounds("bad", false)).toBeNull();
  });
});
