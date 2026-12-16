import { describe, expect, it } from "vitest";
import { storyPathOwned, storyPublishInput, storyVerdict, bytesToBase64 } from "./storyPublish";

const me = "11111111-1111-1111-1111-111111111111";
const other = "22222222-2222-2222-2222-222222222222";

describe("story publishing authorization", () => {
  it("accepts only uploads in the caller's own folder", () => {
    expect(storyPathOwned(`${me}/1-0.jpg`, me)).toBe(true);
    expect(storyPathOwned(`${other}/1-0.jpg`, me)).toBe(false);
    expect(storyPathOwned(`${me}/../${other}/x.jpg`, me)).toBe(false);
  });
  it("has no client-settable moderation field in the publish input", () => {
    const parsed = storyPublishInput.parse({ path: `${me}/1-0.jpg`, caption: null, visibility: "public", mediaType: "image", sequenceId: null, overlays: [], moderation_status: "approved" } as never);
    expect(parsed).not.toHaveProperty("moderation_status");
    expect(() => storyPublishInput.parse({ path: `${me}/1-0.jpg`, caption: null, visibility: "everyone", mediaType: "image", sequenceId: null, overlays: [] })).toThrow();
  });
  it("approves only an explicit passing image check; failures stay pending, blocks are rejected", () => {
    expect(storyVerdict("image", { allowed: true, category: "card" }).status).toBe("approved");
    expect(storyVerdict("image", { allowed: false, reason: "nudity" })).toMatchObject({ status: "rejected", reason: "nudity" });
    expect(storyVerdict("image", null).status).toBe("pending");
    expect(storyVerdict("image", { allowed: "yes" }).status).toBe("pending");
    expect(storyVerdict("video", null).status).toBe("pending");
    expect(storyVerdict("video", { allowed: true }).status).toBe("pending");
  });
  it("encodes image bytes for the safety check", () => {
    expect(bytesToBase64(new TextEncoder().encode("hi"))).toBe("aGk=");
  });
});
