/**
 * Companion Mode: the seller opens their own show on a second device while another device is broadcasting it.
 * The second device must never start a second broadcast; it becomes a remote control for the same show.
 */
type CompanionDecision = "host" | "pending" | "companion";

const KEY = (streamId: string) => `pb-broadcast-device:${streamId}`;

/** Whether this device is the one that started (or took over) the broadcast of this show. */
export function broadcastsFromThisDevice(streamId: string, store: Pick<Storage, "getItem"> | null | undefined): boolean {
  try { return store?.getItem(KEY(streamId)) === "1"; } catch { return false; }
}

export function rememberBroadcastDevice(streamId: string, store: Pick<Storage, "setItem"> | null | undefined): void {
  try { store?.setItem(KEY(streamId), "1"); } catch { /* private browsing: the page then asks the video service each time */ }
}

/**
 * What this seller device is for the show.
 * - A show that is not live yet, or a device that already broadcasts it, is the host (unchanged behaviour).
 * - A live show on a device that does not broadcast it waits for the video service's answer: nothing is started
 *   meanwhile. "Another device is connected" makes it a companion; "nothing is connected" (the other device
 *   crashed or closed) or no answer lets it broadcast as before, so a show can always be recovered.
 */
export function companionDecision(input: { browserHost: boolean; broadcastsHere: boolean; status: string | null | undefined; elsewhere: "unknown" | "yes" | "no" }): CompanionDecision {
  if (!input.browserHost || input.broadcastsHere || input.status !== "live") return "host";
  if (input.elsewhere === "unknown") return "pending";
  return input.elsewhere === "yes" ? "companion" : "host";
}

/** A camera name for the seller's own lists: the device's name without the hardware identifier browsers append. */
export function sellerCameraName(label: string | null | undefined, position: number): string {
  const cleaned = String(label ?? "").replace(/\s*\(\s*[0-9a-f]{4}\s*:\s*[0-9a-f]{4}\s*\)/gi, "").replace(/\s+/g, " ").trim();
  // An empty name or a bare identifier (long hexadecimal string) is never shown.
  if (!cleaned || /^[0-9a-f-]{16,}$/i.test(cleaned)) return `Camera ${position}`;
  return cleaned.length > 40 ? `${cleaned.slice(0, 39)}…` : cleaned;
}

/**
 * Reads the video service's answer. "yes" = another device is (or may be) broadcasting. Only a clear "nothing is
 * connected", or a show that has nothing to ask, is "no"; no answer at all counts as "yes" so a second broadcast
 * is never started on a guess.
 */
export function broadcastElsewhereFrom(answer: { ready: boolean | null; source?: string; reason?: string }): "yes" | "no" {
  if (answer.ready === true) return answer.source === "provider" ? "yes" : "no";
  if (answer.ready === null) return "yes";
  return "no";
}
