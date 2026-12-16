import { describe, expect, it } from "vitest";
import { storageObjectPath } from "./securityMediaPolicy";

describe("bounded literal media paths", () => {
  it.each(["public", "sign", "authenticated"])("reads legacy %s references without query capabilities", mode => {
    expect(storageObjectPath(`https://media.example/storage/v1/object/${mode}/stories/member/photo%20one.jpg?token=ignored`, "stories")).toBe("member/photo one.jpg");
  });
  it("rejects crafted patterns and unknown buckets", () => {
    for (const bucket of ["(a+)+$", "stories|avatars", "unknown", ""]) expect(storageObjectPath("a".repeat(4000), bucket)).toBeNull();
  });
  it("rejects wrong bucket, prefixes and excessive inputs", () => {
    expect(storageObjectPath("https://media.example/storage/v1/object/public/avatars/a.jpg", "stories")).toBeNull();
    expect(storageObjectPath("https://media.example/other/storage/v1/object/public/stories/a.jpg", "stories")).toBeNull();
    expect(storageObjectPath("a".repeat(4097), "stories")).toBeNull();
  });
  it.each(["member/../photo.jpg", "member//photo.jpg", "member/./photo.jpg", "member\\photo.jpg", "member/photo.jpg?token=x"])("rejects unsafe raw path %s", path => {
    expect(storageObjectPath(path, "stories")).toBeNull();
  });
  it("preserves authorized raw object references", () => {
    expect(storageObjectPath("member/photo.jpg", "stories")).toBe("member/photo.jpg");
  });
});