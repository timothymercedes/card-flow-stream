// Opens or saves the original carrier label of the seller's own order through this site, so no browser has to reach
// the carrier's file store. The file is passed on unchanged, and nothing here can buy postage.
import { supabase } from "@/integrations/supabase/client";

export type LabelResult = { ok: true; saved: boolean } | { ok: false; error: string };
const TRY_AGAIN = "The label could not be opened right now. Nothing was bought. Please try again.";

async function loadLabel(orderId: string): Promise<{ url: string; name: string } | { error: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { error: "Sign in again to open this label." };
  const response = await fetch(`/api/shipping-label/${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (!response) return { error: TRY_AGAIN };
  if (!response.ok) return { error: (await response.text().catch(() => "")).slice(0, 300) || TRY_AGAIN };
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  // Kept long enough to print or save from the opened tab, then released.
  window.setTimeout(() => URL.revokeObjectURL(url), 15 * 60_000);
  return { url, name: response.headers.get("X-Label-File-Name") || `PullBidLive-label.${blob.type === "image/png" ? "png" : "pdf"}` };
}

function save(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener"; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
}

/**
 * Opens the label in a new tab for printing. Call it directly from the tap or click: the tab is opened at once, before
 * the file arrives, so browsers do not treat it as a pop-up. When a browser refuses the tab, the label is saved instead.
 */
export async function openLabel(orderId: string): Promise<LabelResult> {
  const tab = typeof window === "undefined" ? null : window.open("", "_blank");
  if (tab) { try { tab.opener = null; tab.document.title = "Shipping label"; tab.document.body.textContent = "Opening your label…"; } catch { /* the tab still opens */ } }
  const file = await loadLabel(orderId);
  if ("error" in file) { tab?.close(); return { ok: false, error: file.error }; }
  if (tab && !tab.closed) { tab.location.replace(file.url); return { ok: true, saved: false }; }
  save(file.url, file.name);
  return { ok: true, saved: true };
}

/** Saves the label file to the device. */
export async function downloadLabel(orderId: string): Promise<LabelResult> {
  const file = await loadLabel(orderId);
  if ("error" in file) return { ok: false, error: file.error };
  save(file.url, file.name);
  return { ok: true, saved: true };
}
