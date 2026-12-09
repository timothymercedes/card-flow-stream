import { gifIdFromMessage, gifMessage, isGifId } from './gifs';
export function feedGifContent(caption: string, gifId: string): string {
  if (!isGifId(gifId)) throw new Error('Choose a GIF from GIPHY.');
  return [caption.trim(), gifMessage(gifId)].filter(Boolean).join('\n');
}
export function readFeedGif(caption: string): { text: string; gifId: string | null } {
  const lines = caption.split('\n');
  const last = lines.at(-1) ?? '';
  const gifId = gifIdFromMessage(last);
  return { text: gifId ? lines.slice(0, -1).join('\n') : caption, gifId };
}
export const feedGifRatingAllowed = (rating: unknown) => rating === 'g' || rating === 'pg' || rating === 'pg-13';