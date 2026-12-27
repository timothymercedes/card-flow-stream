// Vault photos are stored as picture files in the member's own Vault photo folder; a Vault record keeps only
// the links. A picture written into the record itself made one item weigh megabytes and stalled the whole Vault.
import { compressImage } from "@/lib/imageCompress";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { supabase } from "@/integrations/supabase/client";

export const VAULT_PHOTO_BUCKET = "vault-images";
export const VAULT_PHOTO_MAX_EDGE = 1600;

/** A picture carried inside the text itself (data: address) instead of a link to a stored file. */
export function isEmbeddedPhoto(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("data:");
}

/** The picture bytes of an embedded photo, or null when the text is not a readable embedded picture. */
export function embeddedPhotoBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) return null;
  try {
    const raw = atob(match[2]!.replace(/\s/g, ""));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes.length ? new Blob([bytes], { type: match[1]!.toLowerCase() }) : null;
  } catch { return null; }
}

export type PhotoUploader = (photo: Blob) => Promise<string>;

/**
 * Turns every embedded photo in the given places into the link of its stored file. Links and empty places pass
 * through unchanged, the same picture used in several places is stored once, and a failed upload throws so the
 * caller stops before saving: an embedded photo never reaches a Vault record.
 */
export async function linkPhotos<K extends string>(places: Record<K, string | null | undefined>, upload: PhotoUploader): Promise<Record<K, string | null>> {
  const stored = new Map<string, Promise<string>>();
  const out = {} as Record<K, string | null>;
  for (const key of Object.keys(places) as K[]) {
    const value = places[key];
    if (!value) { out[key] = null; continue; }
    if (!isEmbeddedPhoto(value)) { out[key] = value; continue; }
    let link = stored.get(value);
    if (!link) {
      const blob = embeddedPhotoBlob(value);
      if (!blob) throw new Error("This photo could not be read. Please choose it again.");
      link = upload(blob);
      stored.set(value, link);
    }
    const url = await link;
    if (!url || isEmbeddedPhoto(url)) throw new Error("This photo could not be uploaded. Please try again.");
    out[key] = url;
  }
  return out;
}

/** Stores one picture, shrunk for the web, in the signed-in member's own Vault photo folder and returns its link. */
export function vaultPhotoUploader(userId: string): PhotoUploader {
  return async (photo) => {
    const file = await compressImage(new File([photo], "vault-photo.jpg", { type: photo.type || "image/jpeg" }), { maxDimension: VAULT_PHOTO_MAX_EDGE, quality: 0.82 });
    const path = `${userId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const { error } = await managedStorageUpload(VAULT_PHOTO_BUCKET, path, file, { contentType: file.type || "image/jpeg", cacheControl: "3600", label: "Vault photo" });
    if (error) throw new Error(error.message);
    return supabase.storage.from(VAULT_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  };
}

/** A chosen photo, shrunk first, as a small preview the form can show and recognise before the item is saved. */
export async function photoForForm(file: File): Promise<string> {
  const small = await compressImage(file, { maxDimension: VAULT_PHOTO_MAX_EDGE, quality: 0.82 });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(small);
  });
}
