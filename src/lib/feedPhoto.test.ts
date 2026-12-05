import { describe, expect, it } from "vitest";
import { feedPhotoFileProblem, feedPhotoInput, feedPhotoPath, feedPhotoPathOwned, sniffImageMime, MAX_FEED_PHOTO_BYTES } from "./feedPhoto";

const me = "11111111-2222-3333-4444-555555555555";
const other = "99999999-2222-3333-4444-555555555555";
const file = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("feed photo posts", () => {
  it("accepts only a feed photo in the member's own folder", () => {
    const path = feedPhotoPath(me, file, "jpg");
    expect(feedPhotoPathOwned(path, me)).toBe(true);
    expect(feedPhotoPathOwned(path, other)).toBe(false);
    expect(feedPhotoPathOwned(`${me}/avatar-1.jpg`, me)).toBe(false);
    expect(feedPhotoPathOwned(`${me}/feed/../${file}.jpg`, me)).toBe(false);
    expect(feedPhotoInput.safeParse({ path: `${me}/feed/${file}.svg`, caption: "", allowComments: true }).success).toBe(false);
    expect(feedPhotoInput.safeParse({ path, caption: "My pull", allowComments: true }).success).toBe(true);
  });

  it("limits photos to JPG, PNG or WebP under 8 MB", () => {
    expect(feedPhotoFileProblem({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(feedPhotoFileProblem({ type: "image/gif", size: 1000 })).toMatch(/JPG/);
    expect(feedPhotoFileProblem({ type: "video/mp4", size: 1000 })).toMatch(/JPG/);
    expect(feedPhotoFileProblem({ type: "image/png", size: MAX_FEED_PHOTO_BYTES + 1 })).toMatch(/8 MB/);
  });

  it("trusts the file's real contents, not its name", () => {
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe("image/png");
    expect(sniffImageMime(new TextEncoder().encode("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageMime(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImageMime(new Uint8Array([]))).toBeNull();
  });
});
