import { requestReadClient } from './securityAccount.server';

type ActivityRow = { id: string; activity_kind?: string | null };
type PublicRead = { from: (table: 'posts') => { select: (columns: 'id') => { in: (column: 'id', ids: string[]) => PromiseLike<{ data: { id: string }[] | null; error: unknown }> } } };
/** Public projection: an anonymous read applies the existing current-source policy even when the profile caller owns it. */
export async function publicActivityRows<T extends ActivityRow>(rows: T[], read?: PublicRead): Promise<T[]> {
  const ids = rows.filter(row => !!row.activity_kind).map(row => row.id);
  if (!ids.length) return rows;
  const client: PublicRead = read ?? (requestReadClient() as unknown as PublicRead);
  const result = await client.from('posts').select('id').in('id', ids);
  const visible = new Set((result.error ? [] : result.data ?? []).map(row => row.id));
  return rows.filter(row => !row.activity_kind || visible.has(row.id));
}
