// Saves or removes a group's picture for its owner or an administrator. Members cannot write group records
// from the browser, so this server step rechecks the caller's current role, the folder and the real file.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { canSetGroupPicture, groupPictureBytesAllowed, groupPicturePathAllowed } from "./groupPicture";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabaseAdmin as any;
const BUCKET = "message-attachments";
export type GroupPictureResult = { ok: true; path: string | null } | { ok: false; reason: "not_allowed" | "bad_file" | "error" };

export async function setGroupPicture(callerId: string, groupId: string, path: string | null): Promise<GroupPictureResult> {
  const [{ data: member }, { data: group }] = await Promise.all([
    db.from("chat_group_members").select("role, status").eq("group_id", groupId).eq("user_id", callerId).maybeSingle(),
    db.from("chat_groups").select("picture_path, closed_at").eq("id", groupId).maybeSingle(),
  ]);
  if (!group || !canSetGroupPicture(member?.role, member?.status, group.closed_at)) return { ok: false, reason: "not_allowed" };
  if (path !== null) {
    if (!groupPicturePathAllowed(path, callerId, groupId)) return { ok: false, reason: "bad_file" };
    const file = await supabaseAdmin.storage.from(BUCKET).download(path);
    if (file.error || !file.data) return { ok: false, reason: "bad_file" };
    if (!groupPictureBytesAllowed(path, new Uint8Array(await file.data.arrayBuffer()))) {
      await supabaseAdmin.storage.from(BUCKET).remove([path]);
      return { ok: false, reason: "bad_file" };
    }
  }
  const previous: string | null = group.picture_path ?? null;
  if (previous === path) return { ok: true, path };
  const { error } = await db.from("chat_groups").update({ picture_path: path, updated_at: new Date().toISOString() }).eq("id", groupId).is("closed_at", null);
  if (error) { console.error("group picture save failed", error.message); return { ok: false, reason: "error" }; }
  // The group's own record of the change, written the same way as renames.
  await db.rpc("_chat_group_note", { _group: groupId, _me: callerId, _text: path ? "changed the group picture" : "removed the group picture" }).then(() => {}, () => {});
  // The replaced picture is deleted unless a message in the group still uses that file.
  if (previous) {
    const { count } = await db.from("chat_group_messages").select("id", { count: "exact", head: true }).eq("group_id", groupId).eq("attachment->>path", previous);
    if (!count) await supabaseAdmin.storage.from(BUCKET).remove([previous]);
  }
  return { ok: true, path };
}
