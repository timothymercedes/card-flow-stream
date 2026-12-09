import { cleanGifResults, GIF_QUERY_MAX, type GifSearchAnswer } from "./gifs";

/** Searches GIPHY (or lists what is trending when nothing is typed). The key never leaves the server. */
export async function searchGifs(query: string): Promise<GifSearchAnswer> {
  const key = process.env["GIPHY_API_KEY"];
  if (!key) return { status: "unavailable" };
  const q = query.trim().slice(0, GIF_QUERY_MAX);
  const url = new URL(q ? "https://api.giphy.com/v1/gifs/search" : "https://api.giphy.com/v1/gifs/trending");
  url.searchParams.set("api_key", key);
  url.searchParams.set("limit", "24");
  url.searchParams.set("rating", "pg-13");
  url.searchParams.set("bundle", "messaging_non_clips");
  if (q) url.searchParams.set("q", q);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) { console.error("gif search failed", res.status); return { status: "error" }; }
    const body = (await res.json()) as { data?: unknown };
    return { status: "ok", items: cleanGifResults(body.data) };
  } catch (e) { console.error("gif search failed", (e as Error)?.name); return { status: "error" }; }
}
