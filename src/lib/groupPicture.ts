// Group picture rules shared by the screens, the save step and the file check. The server repeats every rule.
import { sniffMime } from "./messaging";

export const GROUP_PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const GROUP_PICTURE_MAX_BYTES = 5 * 1024 * 1024;
const EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Only the group's owner and administrators change or remove its picture. */
export const canSetGroupPicture = (role: string | null | undefined, status: string | null | undefined, closedAt: string | null | undefined): boolean =>
  status === "active" && (role === "owner" || role === "admin") && closedAt === null;

/** A picture is shown to members and to people holding an invitation, while the group is open. */
export const groupPictureViewAllowed = (status: string | null | undefined, closedAt: string | null | undefined): boolean =>
  (status === "active" || status === "invited") && closedAt === null;

/** The picture must sit in the uploader's own folder for this group, under a plain file name. */
export function groupPicturePathAllowed(path: string, userId: string, groupId: string): boolean {
  const prefix = `${userId}/groups/${groupId}/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return /^[A-Za-z0-9]{8,64}\.(jpg|jpeg|png|webp)$/.test(name);
}

/** The picture type a stored path claims, or null. */
export function groupPictureMime(path: string): string | null {
  return EXT[path.split(".").pop()?.toLowerCase() ?? ""] ?? null;
}

/** True when the file's real contents are the picture type its name claims and it is small enough. */
export function groupPictureBytesAllowed(path: string, bytes: Uint8Array): boolean {
  const mime = groupPictureMime(path);
  return !!mime && bytes.byteLength > 0 && bytes.byteLength <= GROUP_PICTURE_MAX_BYTES && sniffMime(bytes.subarray(0, 16)) === mime;
}

/** Why a chosen file is refused, or null when it may be used. */
export function groupPictureProblem(file: { type: string; size: number }): string | null {
  if (!(GROUP_PICTURE_TYPES as readonly string[]).includes(file.type)) return "Choose a JPG, PNG or WebP picture";
  if (file.size > GROUP_PICTURE_MAX_BYTES) return "A group picture can be up to 5 MB";
  return null;
}
