// Rules for the Add Reel screen: which files are accepted, what a finished draft needs, and how the
// caption that discovery reads is built. Shared by the screen, the upload task and the server check.
import { z } from "zod";
import { candidateAudience } from "./personalProfileCandidate";
import { REEL_CATEGORY_LIST, categoryHashtag } from "./reelCategories";

export const REEL_MAX_BYTES = 20 * 1024 * 1024;
export const REEL_FILE_TYPES = { "video/mp4": "mp4", "video/webm": "webm" } as const;
export const REEL_MAX_CATEGORIES = 3;
export const REEL_MAX_HASHTAGS = 10;
export const REEL_CAPTION_MAX = 2000;

export const REEL_RATINGS = [
  { key: "pg13", label: "PG-13", title: "Clean content", rules: "No profanity or bad language, no sexual content, no nudity. Suitable for all members." },
  { key: "r", label: "R", title: "Mature language and themes", rules: "Strong language, adult conversation and mature topics are allowed. Shown to adults only. Nudity, pornography and explicit sexual content are never allowed." },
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
export const reelBeginInput = reelDraft.extend({ draft_id: z.string().uuid(), extension: z.enum(["mp4", "webm"]) }).strict();
export type ReelBeginInput = z.infer<typeof reelBeginInput>;

export function reelFileProblem(file: { type: string; size: number } | null | undefined): string | null {
  if (!file) return "Choose or record a video first.";
  const type = (file.type.split(";")[0] ?? "").trim();
  if (!(type in REEL_FILE_TYPES)) return "This video format isn't supported. Choose an MP4 or WebM video.";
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
