// The seller's Camera Manager: what each camera's state is, what the seller can do about it, and what a camera
// error really means. Pure, so the wording and the rules are tested without a camera.

export type CameraState = "live" | "reconnecting" | "paused" | "disconnected" | "hidden" | "no_picture";
export type CameraRowInput = { id: string; kind: "camera" | "screen" | "phone"; label: string; deviceId?: string; visible: boolean; hasVideo: boolean; ownsStream?: boolean;
  /** The camera is connected but is sending no picture right now (the device or the system has stopped its frames). */
  noPicture?: boolean };
export type CameraRow = {
  id: string; name: string; kind: CameraRowInput["kind"];
  /** Shown to the seller only. Buyers never see device names. */
  device: string;
  state: CameraState; stateLabel: string;
  canReconnect: boolean; canReplace: boolean; canRemove: boolean;
};

const STATE_LABEL: Record<CameraState, string> = { live: "Live", reconnecting: "Reconnecting…", paused: "Paused", disconnected: "Disconnected", hidden: "Off screen", no_picture: "No picture" };

export function cameraState(row: Pick<CameraRowInput, "visible" | "hasVideo" | "noPicture">, lost: boolean, recovering: boolean, paused: boolean): CameraState {
  if (lost || !row.hasVideo) return recovering ? "reconnecting" : "disconnected";
  if (paused) return "paused";
  // Connected but sending nothing is never called Live. It does not count as a lost feed: the bid rules are unchanged.
  if (row.noPicture && row.visible) return "no_picture";
  return row.visible ? "live" : "hidden";
}

export function cameraRows(input: { sources: readonly CameraRowInput[]; devices: readonly { deviceId: string; label: string }[]; lostIds: readonly string[]; recoveringIds: readonly string[]; paused: boolean }): CameraRow[] {
  return input.sources.map((s) => {
    const state = cameraState(s, input.lostIds.includes(s.id), input.recoveringIds.includes(s.id), input.paused && s.kind === "camera");
    const known = input.devices.find((d) => d.deviceId === s.deviceId)?.label?.trim();
    const device = s.kind === "screen" ? "Screen share" : s.kind === "phone" ? "Phone camera (linked device)" : known || (s.deviceId ? "This device's camera" : "Camera on this device");
    const own = s.ownsStream !== false && s.kind === "camera";
    return { id: s.id, name: s.label, kind: s.kind, device, state, stateLabel: STATE_LABEL[state], canReconnect: own && (state === "disconnected" || state === "reconnecting" || state === "no_picture"), canReplace: own, canRemove: true };
  });
}

/** Every camera feed is gone (not merely paused by the seller): buyers cannot see the merchandise. */
export function allFeedsDown(rows: readonly Pick<CameraRow, "state">[]): boolean {
  return rows.length > 0 && rows.every((r) => r.state === "disconnected" || r.state === "reconnecting");
}

export type CameraProblem = "blocked" | "system_blocked" | "embedded" | "no_camera" | "not_found" | "busy" | "unsupported" | "insecure" | "limit" | "unknown";
/** What is known around the failure. Without it a missing device is read as "that camera", as before. */
export type CameraProblemContext = {
  /** A particular camera was asked for (a saved or picked one), not "any camera". */
  requestedDevice?: boolean;
  /** The page runs inside another page (a preview frame), where the browser may not offer cameras at all. */
  embedded?: boolean;
};
export function cameraProblem(error: unknown, context: CameraProblemContext = {}): CameraProblem {
  const e = error as { name?: string; message?: string } | null;
  const name = e?.name ?? "", message = String(e?.message ?? "");
  if (name === "NotAllowedError" || name === "SecurityError") {
    // The browser says which side refused: the site permission, or the computer's own privacy setting.
    if (/by system|operating system|by the os/i.test(message)) return "system_blocked";
    return context.embedded ? "embedded" : "blocked";
  }
  if (name === "NotFoundError") return context.requestedDevice === false ? "no_camera" : "not_found";
  if (name === "OverconstrainedError") return "not_found";
  if (name === "NotReadableError" || name === "AbortError" || /could not start video|allocate video|already in use|in use by another application|hardware error|device in use/i.test(message)) return "busy";
  if (/doesn't support camera|not supported/i.test(message)) return "unsupported";
  if (/https/i.test(message)) return "insecure";
  return "unknown";
}

/** What to tell the seller, with the step that actually fixes it. Never claims another device holds the camera. */
export function cameraHelp(problem: CameraProblem): { title: string; steps: string[] } {
  switch (problem) {
    case "blocked": return { title: "Camera permission is blocked", steps: ["Tap the camera or lock icon in the address bar and allow the camera.", "Then tap Reconnect."] };
    case "system_blocked": return { title: "Your computer or phone is blocking the camera for this browser", steps: ["Windows: Settings, Privacy & security, Camera, and switch on camera access for desktop apps. Mac: System Settings, Privacy & Security, Camera, and switch on your browser. Phone: allow the camera for the browser in the phone's settings.", "Then reload this page and start the camera again."] };
    case "embedded": return { title: "The camera cannot be used inside this preview window", steps: ["Open the show in its own browser tab, then start the camera there."] };
    case "no_camera": return { title: "This device is not showing any camera to the browser", steps: ["Check that the camera is plugged in and switched on, and that its privacy cover or camera key is open.", "If another camera app on this device also shows nothing, the device itself has no working camera right now.", "Then tap Scan or Add camera. Nothing else in your show is affected."] };
    case "not_found": return { title: "That camera was not found", steps: ["Check that it is plugged in and switched on.", "Tap Reconnect, or use Replace to pick another camera."] };
    case "busy": return { title: "The camera did not open", steps: ["Another program on this device is holding it: close OBS, a video call or another browser tab that shows this camera.", "Unplug the camera and plug it back in if it is a USB camera.", "Then tap Reconnect. Your show, other cameras, sound and chat keep running."] };
    case "unsupported": return { title: "This browser cannot use cameras", steps: ["Open the show in Chrome, Edge, Safari or Firefox."] };
    case "insecure": return { title: "Camera needs the secure address", steps: ["Open the show through its https address."] };
    case "limit": return { title: "Three cameras is the limit", steps: ["Remove one camera before adding another."] };
    default: return { title: "The camera could not be opened", steps: ["Tap Reconnect.", "If it keeps failing, use Replace to pick another camera."] };
  }
}
export const cameraHelpText = (problem: CameraProblem) => { const h = cameraHelp(problem); return `${h.title}. ${h.steps.join(" ")}`; };


/**
 * Why a new auction round cannot start from this browser's broadcast, in the seller's words. The rule itself (no
 * round without a picture reaching buyers) is decided by the caller and the server; this only names the real reason.
 */
export function broadcastBlockReason(input: { cameras: number; camerasWithPicture: number; publishState: "idle" | "connecting" | "live" | "reconnecting"; everConnected: boolean }): string {
  if (input.cameras === 0) return "No camera is on in your show yet. Open Cameras and start a camera; the round can start once the badge shows LIVE.";
  if (input.camerasWithPicture === 0) return "Your camera stopped sending a picture. Open Cameras and tap Reconnect; the round can start once the picture is back.";
  if (input.publishState === "reconnecting") return input.everConnected
    ? "Your video is not reaching viewers right now. Start the next round as soon as the broadcast reconnects."
    : "Your camera works, but this device has not been able to connect to the video service yet. Check its internet connection; it keeps trying by itself.";
  return "Your broadcast is still connecting. Start the round as soon as the badge shows LIVE.";
}
