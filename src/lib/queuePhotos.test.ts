import { describe, expect, it, vi } from "vitest";
import { realVaultPhotos, validateQueuePhotos, writeQueueWithPhotos } from "./queuePhotos";

const A = "https://x.test/storage/a.jpg";
const B = "https://x.test/storage/b.jpg";

describe("live queue photo rule", () => {
  it("needs at least 2 real photos", () => {
    expect(validateQueuePhotos([])).toMatch(/at least 2/);
    expect(validateQueuePhotos([A])).toMatch(/at least 2/);
    expect(validateQueuePhotos([A, B])).toBeNull();
  });
  it("allows at most 10 photos", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `https://x.test/p${i}.jpg`);
    expect(validateQueuePhotos(eleven.slice(0, 10))).toBeNull();
    expect(validateQueuePhotos(eleven)).toMatch(/at most 10/);
  });
  it("rejects AI images", () => {
    expect(validateQueuePhotos([A, "https://x.test/functions/v1/generate-card-image/1.png"])).toMatch(/AI/);
    expect(validateQueuePhotos([A, "https://x.test/ai-generated/1.png"])).not.toBeNull();
  });
  it("never offers a Vault card's AI image for sale", () => {
    const ai = "https://x.test/storage/ai.png";
    expect(realVaultPhotos({ image_url: ai, ai_image_url: ai, image_source: "ai_generated", back_image_url: B })).toEqual([B]);
    expect(realVaultPhotos({ image_url: A, back_image_url: B, image_gallery: [{ url: ai, type: "ai_generated" }, { url: A, type: "catalog" }] })).toEqual([A, B]);
  });
  it("keeps selling working when the photo list cannot be stored yet", async () => {
    const write = vi.fn()
      .mockResolvedValueOnce({ error: { code: "PGRST204", message: "Could not find the 'photos' column" } })
      .mockResolvedValueOnce({ error: null });
    const r = await writeQueueWithPhotos([{ title: "t", image_url: A, photos: [A, B] }], write);
    expect(r).toEqual({ error: null, photosSaved: false });
    expect(write.mock.calls[1]![0]).toEqual([{ title: "t", image_url: A }]);
  });
  it("does not hide other save errors", async () => {
    const write = vi.fn().mockResolvedValue({ error: { code: "42501", message: "denied" } });
    const r = await writeQueueWithPhotos([{ photos: [A, B] }], write);
    expect(r.error?.code).toBe("42501");
    expect(write).toHaveBeenCalledTimes(1);
  });
});
