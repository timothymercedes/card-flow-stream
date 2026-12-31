// Opens or saves the original carrier label of the member's own order or PB Trade shipment through this site, so no browser has to reach
// the carrier's file store. The file is passed on unchanged, and nothing here can buy postage.
import { supabase } from "@/integrations/supabase/client";
import { isNative } from "@/lib/capacitor";
import { NEEDS_APP_UPDATE, shareFileNatively } from "@/lib/nativeFiles";

export type LabelResult = { ok: true; saved: boolean; embedded?: boolean; shared?: boolean } | { ok: false; error: string };

/**
 * True when the site is shown inside another page's window, such as the editor's preview. Browsers refuse to display a
 * PDF in a tab opened from such a window ("This page has been blocked"), whatever address the PDF has, so the label is
 * saved to the device there instead of opened. On the site itself this is always false.
 */
export function insideEmbeddedWindow(): boolean {
  try { return typeof window !== "undefined" && window.self !== window.top; } catch { return true; }
}
const TRY_AGAIN = "The label could not be opened right now. Nothing was bought. Please try again.";

export type LabelKind = "order" | "trade";
async function loadLabel(id: string, kind: LabelKind): Promise<{ url: string; name: string; blob: Blob } | { error: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { error: "Sign in again to open this label." };
  const response = await fetch(`/api/${kind === "trade" ? "trade-label" : "shipping-label"}/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (!response) return { error: TRY_AGAIN };
  if (!response.ok) return { error: (await response.text().catch(() => "")).slice(0, 300) || TRY_AGAIN };
  const blob = await response.blob();
  // The server recorded the hand-over; open screens show it at once.
  if (kind === "order" && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pbl:label-opened", { detail: id }));
  const url = URL.createObjectURL(blob);
  // Kept long enough to print or save from the opened tab, then released.
  window.setTimeout(() => URL.revokeObjectURL(url), 15 * 60_000);
  return { url, blob, name: response.headers.get("X-Label-File-Name") || `PullBidLive-label.${blob.type === "image/png" ? "png" : "pdf"}` };
}

/** Inside the phone app the label goes to the phone's share sheet, which offers Print and Save to files. */
async function handOverInApp(id: string, kind: LabelKind): Promise<LabelResult> {
  const file = await loadLabel(id, kind);
  if ("error" in file) return { ok: false, error: file.error };
  const result = await shareFileNatively(file.blob, file.name, "Print or save your label");
  if (result === "needs-update") return { ok: false, error: NEEDS_APP_UPDATE };
  if (result === "failed") return { ok: false, error: TRY_AGAIN };
  return { ok: true, saved: false, shared: true };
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
export async function openLabel(id: string, kind: LabelKind = "order"): Promise<LabelResult> {
  if (isNative()) return handOverInApp(id, kind);
  if (insideEmbeddedWindow()) {
    const file = await loadLabel(id, kind);
    if ("error" in file) return { ok: false, error: file.error };
    save(file.url, file.name);
    return { ok: true, saved: true, embedded: true };
  }
  const tab = typeof window === "undefined" ? null : window.open("", "_blank");
  if (tab) { try { tab.opener = null; tab.document.title = "Shipping label"; tab.document.body.textContent = "Opening your label…"; } catch { /* the tab still opens */ } }
  const file = await loadLabel(id, kind);
  if ("error" in file) { tab?.close(); return { ok: false, error: file.error }; }
  if (tab && !tab.closed) { tab.location.replace(file.url); return { ok: true, saved: false }; }
  save(file.url, file.name);
  return { ok: true, saved: true };
}

/** Saves the label file to the device. */
export async function downloadLabel(id: string, kind: LabelKind = "order"): Promise<LabelResult> {
  if (isNative()) return handOverInApp(id, kind);
  const file = await loadLabel(id, kind);
  if ("error" in file) return { ok: false, error: file.error };
  save(file.url, file.name);
  return { ok: true, saved: true };
}
