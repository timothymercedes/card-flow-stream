import { describe, expect, it } from "vitest";
import { canSetGroupPicture, groupPictureBytesAllowed, groupPicturePathAllowed, groupPictureProblem, groupPictureViewAllowed, GROUP_PICTURE_MAX_BYTES } from "./groupPicture";

const me = "11111111-1111-4111-8111-111111111111", group = "22222222-2222-4222-8222-222222222222";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("group picture rules", () => {
  it("lets only the active owner and administrators of an open group change it", () => {
    expect(canSetGroupPicture("owner", "active", null)).toBe(true);
    expect(canSetGroupPicture("admin", "active", null)).toBe(true);
    expect(canSetGroupPicture("member", "active", null)).toBe(false);
    expect(canSetGroupPicture("admin", "invited", null)).toBe(false);
    expect(canSetGroupPicture("owner", "active", "2026-12-09T00:00:00Z")).toBe(false);
    expect(canSetGroupPicture(undefined, undefined, undefined)).toBe(false);
  });
  it("shows it to members and invited people only while the group is open", () => {
    expect(groupPictureViewAllowed("active", null)).toBe(true);
    expect(groupPictureViewAllowed("invited", null)).toBe(true);
    expect(groupPictureViewAllowed("removed", null)).toBe(false);
    expect(groupPictureViewAllowed(undefined, null)).toBe(false);
    expect(groupPictureViewAllowed("active", "2026-12-09T00:00:00Z")).toBe(false);
    expect(groupPictureViewAllowed("active", undefined)).toBe(false);
  });
  it("accepts only a plain picture file in the uploader's own folder for that group", () => {
    expect(groupPicturePathAllowed(`${me}/groups/${group}/abcdef0123456789.jpg`, me, group)).toBe(true);
    expect(groupPicturePathAllowed(`${group}/groups/${group}/abcdef0123456789.jpg`, me, group)).toBe(false);
    expect(groupPicturePathAllowed(`${me}/groups/${me}/abcdef0123456789.jpg`, me, group)).toBe(false);
    expect(groupPicturePathAllowed(`${me}/groups/${group}/../x/abcdef0123456789.jpg`, me, group)).toBe(false);
    expect(groupPicturePathAllowed(`${me}/groups/${group}/abcdef0123456789.pdf`, me, group)).toBe(false);
    expect(groupPicturePathAllowed(`${me}/groups/${group}/abcdef0123456789.html`, me, group)).toBe(false);
  });
  it("checks the real contents and the size", () => {
    expect(groupPictureBytesAllowed("a/b.jpg", jpeg)).toBe(true);
    expect(groupPictureBytesAllowed("a/b.png", jpeg)).toBe(false);
    expect(groupPictureBytesAllowed("a/b.jpg", new Uint8Array(16))).toBe(false);
    expect(groupPictureBytesAllowed("a/b.jpg", new Uint8Array(0))).toBe(false);
    const big = new Uint8Array(GROUP_PICTURE_MAX_BYTES + 1); big.set(jpeg);
    expect(groupPictureBytesAllowed("a/b.jpg", big)).toBe(false);
  });
  it("explains a refused file", () => {
    expect(groupPictureProblem({ type: "image/png", size: 10 })).toBeNull();
    expect(groupPictureProblem({ type: "image/gif", size: 10 })).toBe("Choose a JPG, PNG or WebP picture");
    expect(groupPictureProblem({ type: "image/jpeg", size: GROUP_PICTURE_MAX_BYTES + 1 })).toBe("A group picture can be up to 5 MB");
  });
});
