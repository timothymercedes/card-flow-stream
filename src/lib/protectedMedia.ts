import { supabase } from "@/integrations/supabase/client";

/** Local blobs are not transferable authorization links; every new fetch rechecks permission. */
export async function fetchProtectedMedia(reference: string, signal?: AbortSignal) {
  if (!reference.startsWith("/api/secure-media?")) throw new Error("Media unavailable.");
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const response = await fetch(reference, {
    method: "POST", cache: "no-store", ...(signal ? { signal } : {}),
    headers: session ? { Authorization: `Bearer ${session.access_token}` } : {},
  });
  if (!response.ok) throw new Error("Media unavailable.");
  const blob = await response.blob();
  const { data: latest } = await supabase.auth.getSession();
  if (latest.session?.user.id !== session?.user.id) throw new Error("Media unavailable.");
  return URL.createObjectURL(blob);
}