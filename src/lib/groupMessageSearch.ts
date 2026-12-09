import type { GroupDb, GroupMessage, GroupResult } from './groupChat';
import { groupsMissing } from './groupChat';

const COLUMNS = 'id,group_id,sender_id,sender_username,kind,content,share,reply_to_id,mentions,pinned_at,edited_at,deleted_at,deleted_by,created_at';
export const GROUP_SEARCH_PAGE = 40;
/** Search is literal: a member typing % or _ must not accidentally match every message. */
export const groupSearchPattern = (query: string) => `%${query.trim().slice(0, 120).replace(/[\\%_]/g, '\\$&')}%`;
export type GroupSearchPage = { rows: GroupMessage[]; next: number | null };

/** Uses the signed-in client's existing group policy, never a privileged or public read. */
export async function searchGroupMessages(db: GroupDb, groupId: string, query: string, offset = 0): Promise<GroupResult<GroupSearchPage>> {
  if (!groupId || !query.trim()) return { status: 'ok', value: { rows: [], next: null } };
  const start = Math.max(0, Math.floor(offset));
  const { data, error } = await db.from('chat_group_messages').select(COLUMNS)
    .eq('group_id', groupId).is('deleted_at', null).neq('kind', 'system')
    .ilike('content', groupSearchPattern(query)).order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(start, start + GROUP_SEARCH_PAGE);
  if (error) return groupsMissing(error) ? { status: 'unavailable' } : { status: 'error', message: 'Messages could not be searched.' };
  const rows = (data ?? []) as GroupMessage[];
  return { status: 'ok', value: { rows: rows.slice(0, GROUP_SEARCH_PAGE), next: rows.length > GROUP_SEARCH_PAGE ? start + GROUP_SEARCH_PAGE : null } };
}