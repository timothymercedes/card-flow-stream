/**
 * OBS / outside encoders and Live Sale evidence. With OBS, RTMP or an outside WHIP encoder the seller's
 * camera never passes through the show page, so the page cannot take the item photo or the sale clip.
 * Sellers must be told, and must acknowledge it, before a sale show starts that way. Pure, no I/O.
 */
export const OBS_EVIDENCE_TITLE = "Streaming with OBS: no sale photos or clips";
export const OBS_EVIDENCE_SUMMARY =
  "With OBS (or any outside RTMP/WHIP encoder) your camera goes straight to the streaming service and never passes through this page. PullBid Live cannot save the item photo or the short sale clip for your orders.";
export const OBS_EVIDENCE_EFFECTS = [
  "F8, your voice phrase, the camera button and the automatic backup photo will not work.",
  "No sale clip is recorded.",
  "Sales still go through, but each order is marked “evidence missing” and the buyer gets no photo or clip with their receipt.",
] as const;
export const OBS_EVIDENCE_ALTERNATIVES = [
  "Phone: go live from your phone's browser.",
  "Webcam: go live from Chrome or Edge on a computer.",
  "Keeping your OBS scenes: start OBS Virtual Camera and pick it as your camera under Webcam.",
] as const;
export const OBS_EVIDENCE_ACK_LABEL = "I understand that with OBS no item photos or sale clips will be saved for my orders.";
export const OBS_EVIDENCE_SHORT = "Streaming with OBS: item photos and sale clips can't be saved for your orders.";
export const OBS_EVIDENCE_BLOCKED = "Read and tick the OBS notice before you start.";

/** Shows with sales only: Flex rooms sell nothing, so they have no sale evidence to lose. */
export function obsEvidenceNoticeApplies(i: { externalEncoder: boolean; isFlex: boolean }): boolean {
  return i.externalEncoder && !i.isFlex;
}
/** A sale show on an outside encoder may start, resume or open an auction only after the seller acknowledged the notice. */
export function mayStartShow(i: { externalEncoder: boolean; isFlex: boolean; acknowledged: boolean }): boolean {
  return !obsEvidenceNoticeApplies(i) || i.acknowledged;
}

const ACK_HOURS = 12;
const key = (userId: string) => `pbl-obs-evidence-ack:${userId}`;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The acknowledgment is kept for this browser tab and this seller only, and lapses after twelve hours. */
export function readObsEvidenceAck(userId: string | undefined, store: Store | null, now: number = Date.now()): boolean {
  if (!userId || !store) return false;
  try {
    const at = Number(store.getItem(key(userId)));
    return Number.isFinite(at) && at > 0 && at <= now && now - at < ACK_HOURS * 3_600_000;
  } catch { return false; }
}
export function saveObsEvidenceAck(userId: string | undefined, store: Store | null, acknowledged: boolean, now: number = Date.now()): void {
  if (!userId || !store) return;
  try { if (acknowledged) store.setItem(key(userId), String(now)); else store.removeItem(key(userId)); } catch { /* private mode: ask again next time */ }
}
/** This tab's storage, or null on the server and where storage is blocked. */
export function tabStore(): Store | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}
