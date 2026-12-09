// GIFs come only from GIPHY (owner's choice, Dec 9 2026). A GIF is sent as its own message holding GIPHY's
// address for that GIF, so edit, unsend, report and search rules apply unchanged and nothing is copied.
export type GifResult = { id: string; title: string; preview: string };
export type GifSearchAnswer = { status: "ok"; items: GifResult[] } | { status: "unavailable" } | { status: "error" };
export const GIF_QUERY_MAX = 60;
const ID = /^[A-Za-z0-9]{6,40}$/;
const MESSAGE = /^https:\/\/media\.giphy\.com\/media\/([A-Za-z0-9]{6,40})\/giphy\.gif$/;

export const isGifId = (id: string | null | undefined): id is string => !!id && ID.test(id);
/** What is stored in the message for a chosen GIF. */
export const gifMessage = (id: string): string => `https://media.giphy.com/media/${id}/giphy.gif`;
/** The GIPHY id when a message is exactly one GIF, otherwise null. */
export function gifIdFromMessage(content: string | null | undefined): string | null {
  return MESSAGE.exec((content ?? "").trim())?.[1] ?? null;
}
/** The moving picture shown in a conversation, and its still frame for members who prefer reduced motion. */
export const gifMoving = (id: string): string => `https://media.giphy.com/media/${id}/200.gif`;
export const gifStill = (id: string): string => `https://media.giphy.com/media/${id}/200_s.gif`;
/** Keeps only well-formed results whose preview is served by GIPHY over https. */
export function cleanGifResults(raw: unknown): GifResult[] {
  if (!Array.isArray(raw)) return [];
  const out: GifResult[] = [];
  for (const g of raw as Record<string, unknown>[]) {
    const id = typeof g?.["id"] === "string" ? g["id"] : "";
    const images = g?.["images"] as Record<string, { url?: unknown }> | undefined;
    const preview = images?.["fixed_width_small"]?.url ?? images?.["fixed_height_small"]?.url;
    if (!isGifId(id) || typeof preview !== "string" || !/^https:\/\/media[0-9]*\.giphy\.com\//.test(preview)) continue;
    out.push({ id, title: typeof g["title"] === "string" ? g["title"].slice(0, 120) : "", preview });
    if (out.length === 24) break;
  }
  return out;
}
