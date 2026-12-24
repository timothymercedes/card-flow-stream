import { supabase } from "@/integrations/supabase/client";
import { isEmojiOnly, isMissingSchema } from "@/lib/messaging";

export const QUICK_MESSAGE_MAX = 500;

export function quickMessageProblem(text: string, me: string | undefined, otherId: string): string | null {
  const content = text.trim();
  if (!me) return "Sign in to send a message.";
  if (me === otherId) return "You can't message yourself.";
  if (!content) return "Write a message first.";
  if (content.length > QUICK_MESSAGE_MAX) return `Keep it under ${QUICK_MESSAGE_MAX} characters.`;
  return null;
}

/**
 * Sends one private message without opening the conversation page. It is the same insert the Messages page
 * makes, so the database still decides: the first message doubles as the message request when one is needed,
 * and blocks, declined requests and limits are refused there.
 */
export async function sendQuickMessage(me: { id: string; username: string }, otherId: string, text: string): Promise<{ ok: true; id: string } | { ok: false; problem: string }> {
  const problem = quickMessageProblem(text, me.id, otherId);
  if (problem) return { ok: false, problem };
  const content = text.trim();
  const id = crypto.randomUUID();
  const base = { id, sender_id: me.id, sender_username: me.username, recipient_id: otherId, content };
  const db = supabase as unknown as { from: (table: string) => { insert: (row: object) => Promise<{ error: { code?: string; message: string } | null }> } };
  let { error } = await db.from("direct_messages").insert({ ...base, kind: isEmojiOnly(content) ? "emoji" : "text" });
  if (error && isMissingSchema(error)) error = (await db.from("direct_messages").insert(base)).error;
  if (error) return { ok: false, problem: error.message || "The message could not be sent." };
  return { ok: true, id };
}
