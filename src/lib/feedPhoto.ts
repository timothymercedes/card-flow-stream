import { z } from "zod";

// Client-safe rules for Community Feed photo posts. The photo is uploaded to the member's own
// folder, then feedPhoto.functions.ts checks it on the server before the post is created.

export const FEED_PHOTO_BUCKET = "avatars";
export const MAX_FEED_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_FEED_CAPTION = 2000;
export const FEED_PHOTO_TYPES: Record<string, "jpg" | "png" | "webp"> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function feedPhotoPath(userId: string, fileId: string, extension: "jpg" | "png" | "webp") {
  return `${userId}/feed/${fileId}.${extension}`;
}

/** The upload must be a feed photo inside the caller's own folder. */
export function feedPhotoPathOwned(path: string, userId: string) {
  const parts = path.split("/");
  return parts.length === 3 && parts[0] === userId && parts[1] === "feed" && /^[A-Za-z0-9-]{8,64}\.(jpg|png|webp)$/.test(parts[2] ?? "");
}

export const feedPhotoInput = z.object({
  path: z.string().min(10).max(200).regex(/^[0-9a-f-]{36}\/feed\/[A-Za-z0-9-]{8,64}\.(jpg|png|webp)$/),
  caption: z.string().trim().max(MAX_FEED_CAPTION),
  allowComments: z.boolean(),
});

/** Reads the real file type from its first bytes, so a renamed file is not trusted. */
export function sniffImageMime(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  const tag = (from: number) => String.fromCharCode(at(from), at(from + 1), at(from + 2), at(from + 3));
  if (bytes.length >= 12 && tag(0) === "RIFF" && tag(8) === "WEBP") return "image/webp";
  return null;
}

/** Why a chosen file cannot be attached, or null when it is fine. */
export function feedPhotoFileProblem(file: { type: string; size: number }): string | null {
  if (!FEED_PHOTO_TYPES[file.type]) return "Choose a JPG, PNG or WebP photo.";
  if (file.size > MAX_FEED_PHOTO_BYTES) return "Photo must be under 8 MB.";
  if (file.size <= 0) return "That photo is empty.";
  return null;
}
