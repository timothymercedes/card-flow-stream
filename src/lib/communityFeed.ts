import type { CommunityActivityPost } from './communityActivity';

export const FEED_PAGE_SIZE = 20;
export const FEED_COLUMNS = 'id,user_id,username,caption,image_url,created_at,allow_comments,moderation_status';
export const FEED_ACTIVITY_COLUMNS = `${FEED_COLUMNS},activity_kind,activity_source_id,activity_href,activity_updated_at`;
export type CommunityFeedPost = { id: string; user_id: string; username: string; caption: string; image_url: string | null; created_at: string; allow_comments: boolean; moderation_status?: string } & CommunityActivityPost;

export function hashtags(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(/(?:^|[^\p{L}\p{N}_])#([\p{L}][\p{L}\p{N}_]{0,49})/gu), m => m[1].normalize('NFKC').toLowerCase()))];
}
export function escapedFeedSearch(text: string) {
  return text.trim().slice(0, 200).replace(/[\\%_]/g, '\\$&');
}
export function matchesFeedSearch(text: string, query: string) {
  const q = query.trim().normalize('NFKC').toLowerCase();
  if (q.startsWith('#')) return hashtags(text).includes(q.slice(1));
  return text.normalize('NFKC').toLowerCase().includes(q);
}
export function uniqueNewest<T extends { id: string; created_at: string }>(rows: T[]): T[] {
  const byId = new Map<string, T>();
  for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}