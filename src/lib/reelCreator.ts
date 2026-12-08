// Rules for the Add Reel screen: which files are accepted, what a finished draft needs, and how the
// caption that discovery reads is built. Shared by the screen, the upload task and the server check.
import { z } from "zod";
import { candidateAudience } from "./personalProfileCandidate";
import { REEL_CATEGORY_LIST, categoryHashtag } from "./reelCategories";

export const REEL_MAX_BYTES = 20 * 1024 * 1024;
export const REEL_FILE_TYPES = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" } as const;
export const REEL_EXTENSIONS = ["mp4", "webm", "mov"] as const;
export type ReelExtension = (typeof REEL_EXTENSIONS)[number];
export const REEL_MAX_CATEGORIES = 3;
export const REEL_MAX_HASHTAGS = 10;
export const REEL_CAPTION_MAX = 2000;

export const REEL_RATINGS = [
  { key: "pg13", label: "PG-13", title: "Clean content", rules: "No profanity or bad language, no sexual content, no nudity. Suitable for all members." },
  { key: "r", label: "R", title: "Mature language and themes", rules: "Strong language, adult conversation and mature topics are allowed. Shown only to members verified as 18+. Nudity, pornography and explicit sexual content are never allowed." },
] as const;
export type ReelRating = (typeof REEL_RATINGS)[number]["key"];

const KNOWN = new Set(["other", ...REEL_CATEGORY_LIST.map((c) => c.key)]);
const hashtag = z.string().regex(/^[a-z0-9_]{2,30}$/);
export const reelDraft = z.object({
  caption: z.string().trim().max(REEL_CAPTION_MAX),
  hashtags: z.array(hashtag).max(REEL_MAX_HASHTAGS),
  categories: z.array(z.string().refine((k) => KNOWN.has(k), "Unknown category")).min(1).max(REEL_MAX_CATEGORIES),
  rating: z.enum(["pg13", "r"]),
  audience: candidateAudience,
  allow_comments: z.boolean(),
}).strict();
export type ReelDraft = z.infer<typeof reelDraft>;
/** What the server receives to start a Reel. `draft_id` makes a repeated request return the same draft. */
export const reelBeginInput = reelDraft.extend({ draft_id: z.string().uuid(), extension: z.enum(REEL_EXTENSIONS) }).strict();
export type ReelBeginInput = z.infer<typeof reelBeginInput>;
/** Publishing sends the same details again plus one small preview frame for the automatic content check. */
export const reelFinishInput = reelBeginInput.extend({ poster: z.string().max(400_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/).nullable() }).strict();
export type ReelFinishInput = z.infer<typeof reelFinishInput>;

/**
 * Where a Reel's video is stored. The server builds this itself, and the rating is part of the name, so the
 * rating chosen at publishing stays with the video and cannot be edited afterwards.
 */
export const reelObjectPath = (userId: string, r: { draft_id: string; rating: ReelRating; extension: ReelExtension }) => `${userId}/reel-${r.rating}-${r.draft_id}.${r.extension}`;
/** Where a Reel's stored preview picture lives: beside its video, never mistaken for a Reel itself. */
export function reelPosterPath(videoPath: string | null | undefined): string | null {
  return reelRatingFromPath(videoPath) ? (videoPath as string).replace(/\.(?:mp4|webm|mov)$/, ".poster.jpg") : null;
}
export function reelRatingFromPath(path: string | null | undefined): ReelRating | null {
  const m = /\/reel-(pg13|r)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:mp4|webm|mov)$/.exec(path ?? "");
  return m ? (m[1] as ReelRating) : null;
}
/** PG-13 follows the audience the creator chose. R, and any video without a rating, is for its creator and verified adults (18+) only. */
export const canWatchRating = (rating: ReelRating | null | undefined, viewer: { owner: boolean; adult: boolean }) => rating === "pg13" || viewer.owner || viewer.adult;

/** The first bytes of a stored file must be a real video of the kind its name says. */
export function looksLikeVideo(head: Uint8Array, extension: ReelExtension): boolean {
  const at = (i: number, text: string) => [...text].every((c, k) => head[i + k] === c.charCodeAt(0));
  if (extension === "webm") return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  if (at(4, "ftyp")) return true;
  return extension === "mov" && ["moov", "mdat", "wide", "free", "skip"].some((box) => at(4, box));
}

const AUDIENCE_ORDER = ["only_me", "friends", "followers", "public"] as const;
/** A Reel is never shown more widely than its creator's profile: the narrower of the two applies. */
export function effectiveReelAudience(reel: string, profile: string): (typeof AUDIENCE_ORDER)[number] {
  const a = AUDIENCE_ORDER.indexOf(reel as never), b = AUDIENCE_ORDER.indexOf(profile as never);
  return AUDIENCE_ORDER[Math.max(0, Math.min(a < 0 ? 0 : a, b < 0 ? 0 : b))] ?? "only_me";
}

export function reelFileProblem(file: { type: string; size: number } | null | undefined): string | null {
  if (!file) return "Choose or record a video first.";
  const type = (file.type.split(";")[0] ?? "").trim();
  if (!(type in REEL_FILE_TYPES)) return "This video format isn't supported. Choose an MP4, MOV or WebM video.";
  if (file.size > REEL_MAX_BYTES) return `This video is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 20 MB, so pick a shorter clip.`;
  if (file.size === 0) return "This video file is empty. Choose another one.";
  return null;
}
export const reelExtension = (type: string) => REEL_FILE_TYPES[(type.split(";")[0] ?? "").trim() as keyof typeof REEL_FILE_TYPES] ?? null;

/** "#Pokemon, pulls  #pulls" -> ["pokemon", "pulls"]: lower-case, no repeats, at most ten. */
export function parseHashtags(text: string): string[] {
  const tags = text.split(/[\s,]+/).map((t) => t.replace(/^#+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "")).filter((t) => t.length >= 2 && t.length <= 30);
  return [...new Set(tags)].slice(0, REEL_MAX_HASHTAGS);
}

/** The caption as saved: the member's words, then one hashtag per chosen category and their own hashtags. */
export function composeReelCaption(draft: Pick<ReelDraft, "caption" | "hashtags" | "categories">): string {
  const text = draft.caption.trim();
  const already = new Set((text.toLowerCase().match(/#[a-z0-9_]+/g) ?? []).map((t) => t.slice(1)));
  const tags = [...draft.categories.flatMap((k) => { const t = categoryHashtag(k); return t ? [t.slice(1)] : []; }), ...draft.hashtags];
  const extra = [...new Set(tags)].filter((t) => !already.has(t)).map((t) => `#${t}`).join(" ");
  return [text, extra].filter(Boolean).join("\n");
}

/** Everything still missing before Publish, in the member's words. Empty means ready. */
export function reelDraftProblems(draft: { caption: string; hashtags: string[]; categories: string[]; rating: ReelRating | null }, file: { type: string; size: number } | null): string[] {
  const out: string[] = [];
  const f = reelFileProblem(file); if (f) out.push(f);
  if (!draft.rating) out.push("Choose a content rating: PG-13 or R.");
  if (!draft.categories.length) out.push("Pick at least one category.");
  if (draft.categories.length > REEL_MAX_CATEGORIES) out.push(`Pick up to ${REEL_MAX_CATEGORIES} categories.`);
  if (draft.caption.trim().length > REEL_CAPTION_MAX) out.push(`Keep the caption under ${REEL_CAPTION_MAX} characters.`);
  if (!draft.caption.trim() && !draft.hashtags.length) out.push("Add a caption or a hashtag so people can find your Reel.");
  return out;
}
