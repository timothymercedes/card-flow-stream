// Video calls started from a chat are ordinary Flex Live rooms: the chat only carries a short call
// message, and who may enter is decided by the room's existing invitation rules in the database.
export const CALL_MAX_INVITES = 6;
export const CALL_AUDIENCES = ['private', 'everyone'] as const;
export type CallAudience = (typeof CALL_AUDIENCES)[number];

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CALL_PATTERN = new RegExp(`^📹 Flex Live video call\\n/live/(${UUID})$`);

/** The exact text stored in the chat; it reads naturally in previews and alerts. */
export const callMessage = (streamId: string) => `📹 Flex Live video call\n/live/${streamId}`;

/** A message is a call card only when it is exactly a call message — never when a link is merely mentioned. */
export function callIdFromMessage(content: string | null | undefined): string | null {
  return CALL_PATTERN.exec(content ?? '')?.[1] ?? null;
}

/** People to invite: everyone else in the chat, once each, up to the room's camera limit. */
export function callInvitees<T extends { id: string }>(people: readonly T[], me: string): T[] {
  const seen = new Set<string>([me]);
  const out: T[] = [];
  for (const p of people) {
    if (!p.id || seen.has(p.id)) continue;
    seen.add(p.id); out.push(p);
    if (out.length === CALL_MAX_INVITES) break;
  }
  return out;
}

export function callTitle(name: string): string {
  return `Video call · ${name.trim() || 'Chat'}`.slice(0, 80);
}

export type CallView = 'host' | 'ended' | 'invited' | 'accepted' | 'offline' | 'declined' | 'watch' | 'unavailable';

/** What one member sees on a call card, from the records that member is allowed to read. */
export function callView(me: string, stream: { seller_id: string; status: string | null; ended_at?: string | null } | null, invite: { status: string } | null): CallView {
  if (stream && (stream.ended_at || stream.status === 'ended' || stream.status === 'cancelled')) return 'ended';
  if (stream?.seller_id === me) return 'host';
  if (invite?.status === 'pending') return 'invited';
  // A private room is readable by its invited members only while it is live, so an unreadable room
  // may be not started yet or already over: say only what is known, never "ended".
  if (invite?.status === 'accepted') return stream ? 'accepted' : 'offline';
  if (invite?.status === 'declined') return 'declined';
  // No invitation: only a public room is readable, and it may only be watched.
  return stream ? 'watch' : 'unavailable';
}
