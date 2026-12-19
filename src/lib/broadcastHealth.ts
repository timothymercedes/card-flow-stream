// What the host's own device tells the server about its broadcast (pure, client-safe). The server refuses new bids
// while the state is "down" or an "up" device has been silent for a minute; existing bids are never touched. Only the
// host's device reports, so one viewer's connection problem can never pause a show.
export type BroadcastReport = "up" | "down" | "untracked";
/** A reconnect must last this long before it is reported as a confirmed interruption (a brief blip is not one). */
export const BROADCAST_DOWN_CONFIRM_MS = 8_000;
export const BROADCAST_HEARTBEAT_MS = 20_000;
export const BIDDING_PAUSED_MESSAGE = "Bidding is paused while the host's video reconnects. Earlier bids are safe.";

export type BroadcastInput = {
  isHost: boolean; showLive: boolean; sellsItems: boolean;
  /** The show is sent from an outside encoder, which this page cannot observe. */
  externalEncoder: boolean;
  /** The show is sent from this browser. */
  browserBroadcast: boolean;
  publishState: "idle" | "connecting" | "live" | "reconnecting";
  reconnectingForMs: number;
  /** Every camera feed of the show has stopped (not paused on purpose): buyers cannot see the merchandise. */
  noPicture?: boolean;
  noPictureForMs?: number;
};
/** The state to report now, or null when there is nothing this device can truthfully say. */
export function broadcastReport(i: BroadcastInput): BroadcastReport | null {
  if (!i.isHost || !i.showLive || !i.sellsItems) return null;
  if (i.externalEncoder) return "untracked";
  if (!i.browserBroadcast) return null;
  if (i.publishState === "reconnecting") return i.reconnectingForMs >= BROADCAST_DOWN_CONFIRM_MS ? "down" : null;
  // Connected but showing nothing: the same confirmed interruption, after the same wait, so an unplugged cable
  // that comes straight back never pauses anything.
  if (i.publishState === "live" && i.noPicture) return (i.noPictureForMs ?? 0) >= BROADCAST_DOWN_CONFIRM_MS ? "down" : null;
  return i.publishState === "live" ? "up" : null;
}
/** Whether a report should be sent: at once when the state changes, otherwise as a heartbeat. */
export function shouldSendReport(report: BroadcastReport, last: BroadcastReport | null, sinceLastMs: number): boolean {
  if (report !== last) return true;
  return sinceLastMs >= (report === "untracked" ? 15 * BROADCAST_HEARTBEAT_MS : BROADCAST_HEARTBEAT_MS);
}
