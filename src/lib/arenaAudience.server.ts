import { getRequestHeader } from '@tanstack/react-start/server';

/** Public Arena reads keep guest access but validate any supplied bearer before applying blocks. */
export async function arenaRequestViewer(service: { auth: { getUser: (token: string) => PromiseLike<{ data: { user: { id: string } | null }; error: unknown }> } }) {
  const authorization = getRequestHeader('authorization');
  if (!authorization) return undefined;
  if (!authorization.startsWith('Bearer ')) throw new Error('Collector access is temporarily unavailable.');
  const who = await service.auth.getUser(authorization.slice(7));
  if (who.error || !who.data.user) throw new Error('Collector access is temporarily unavailable.');
  return who.data.user.id;
}