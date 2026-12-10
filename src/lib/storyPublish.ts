import { z } from "zod";

// Client-safe rules for publishing a story. The database forces every client-inserted
// story to "pending"; only the server publish path (or an active reviewer) approves it.

export const STORY_VISIBILITIES = ["public", "followers", "close_friends"] as const;
export const MAX_STORY_IMAGE_BYTES = 15 * 1024 * 1024;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const overlay = z.object({
  kind: z.enum(["text", "sticker", "draw", "bg"]),
  value: z.string().max(6000),
  x: z.number().finite(),
  y: z.number().finite(),
  s: z.number().min(0.3).max(6).optional(),
  r: z.number().min(-360).max(360).optional(),
  c: hex.optional(),
  f: z.enum(["plain", "box", "fill"]).optional(),
  w: z.number().min(2).max(60).optional(),
}).superRefine((o, ctx) => {
  // Only a drawing may be long; it must be a plain path. A background is one colour.
  if (o.kind === "draw") { if (!/^[ML0-9 ]+$/.test(o.value)) ctx.addIssue({ code: "custom", message: "Invalid drawing" }); }
  else if (o.kind === "bg") { if (!/^#[0-9a-fA-F]{6}$/.test(o.value)) ctx.addIssue({ code: "custom", message: "Invalid background" }); }
  else if (o.value.length > 200) ctx.addIssue({ code: "custom", message: "Text is too long" });
});

export const storyPublishInput = z.object({
  path: z.string().min(3).max(300).regex(/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/),
  caption: z.string().max(300).nullable(),
  visibility: z.enum(STORY_VISIBILITIES),
  mediaType: z.enum(["image", "video"]),
  sequenceId: z.string().uuid().nullable(),
  overlays: z.array(overlay).max(40),
  // Saving choices; both optional so uploads queued before this change still publish.
  keepInArchive: z.boolean().optional(),
  saveToProfile: z.boolean().optional(),
});
export type StoryPublishInput = z.infer<typeof storyPublishInput>;

/** The upload must live in the caller's own folder of the stories bucket. */
export function storyPathOwned(path: string, userId: string) {
  return path.startsWith(`${userId}/`) && !path.includes("..") && path.split("/").length === 2;
}

export type StoryVerdict =
  | { status: "approved"; category: string | null; reason: null }
  | { status: "rejected"; category: string | null; reason: string }
  | { status: "pending"; category: null; reason: null };

/**
 * Maps the image-safety result to a moderation outcome. A missing or failed check leaves the
 * story pending for staff review instead of approving it.
 */
export function storyVerdict(mediaType: "image" | "video", check: unknown): StoryVerdict {
  // Videos had no automated check before this change; they stay published as before.
  if (mediaType === "video") return { status: "approved", category: "video", reason: null };
  if (!check || typeof check !== "object") return { status: "pending", category: null, reason: null };
  const c = check as { allowed?: unknown; category?: unknown; reason?: unknown };
  const category = typeof c.category === "string" ? c.category.slice(0, 60) : null;
  if (c.allowed === false) {
    return { status: "rejected", category, reason: typeof c.reason === "string" && c.reason ? c.reason.slice(0, 200) : "inappropriate content" };
  }
  if (c.allowed === true) return { status: "approved", category, reason: null };
  return { status: "pending", category: null, reason: null };
}

export function bytesToBase64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
