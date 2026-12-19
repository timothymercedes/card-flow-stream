// The seller's Camera Manager: what each camera's state is, what the seller can do about it, and what a camera
// error really means. Pure, so the wording and the rules are tested without a camera.

export type CameraState = "live" | "reconnecting" | "paused" | "disconnected" | "hidden";
export type CameraRowInput = { id: string; kind: "camera" | "screen" | "phone"; label: string; deviceId?: string; visible: boolean; hasVideo: boolean; ownsStream?: boolean };
export type CameraRow = {
  id: string; name: string; kind: CameraRowInput["kind"];
  /** Shown to the seller only. Buyers never see device names. */
  device: string;
  state: CameraState; stateLabel: string;
  canReconnect: boolean; canReplace: boolean; canRemove: boolean;
};

const STATE_LABEL: Record<CameraState, string> = { live: "Live", reconnecting: "Reconnecting…", paused: "Paused", disconnected: "Disconnected", hidden: "Off screen" };

export function cameraState(row: Pick<CameraRowInput, "visible" | "hasVideo">, lost: boolean, recovering: boolean, paused: boolean): CameraState {
  if (lost || !row.hasVideo) return recovering ? "reconnecting" : "disconnected";
  if (paused) return "paused";
  return row.visible ? "live" : "hidden";
}

export function cameraRows(input: { sources: readonly CameraRowInput[]; devices: readonly { deviceId: string; label: string }[]; lostIds: readonly string[]; recoveringIds: readonly string[]; paused: boolean }): CameraRow[] {
  return input.sources.map((s) => {
    const state = cameraState(s, input.lostIds.includes(s.id), input.recoveringIds.includes(s.id), input.paused && s.kind === "camera");
    const known = input.devices.find((d) => d.deviceId === s.deviceId)?.label?.trim();
    const device = s.kind === "screen" ? "Screen share" : s.kind === "phone" ? "Phone camera (linked device)" : known || (s.deviceId ? "This device's camera" : "Camera on this device");
    const own = s.ownsStream !== false && s.kind === "camera";
    return { id: s.id, name: s.label, kind: s.kind, device, state, stateLabel: STATE_LABEL[state], canReconnect: own && (state === "disconnected" || state === "reconnecting"), canReplace: own, canRemove: true };
  });
}

/** Every camera feed is gone (not merely paused by the seller): buyers cannot see the merchandise. */
export function allFeedsDown(rows: readonly Pick<CameraRow, "state">[]): boolean {
  return rows.length > 0 && rows.every((r) => r.state === "disconnected" || r.state === "reconnecting");
}

export type CameraProblem = "blocked" | "not_found" | "busy" | "unsupported" | "insecure" | "limit" | "unknown";
export function cameraProblem(error: unknown): CameraProblem {
  const e = error as { name?: string; message?: string } | null;
  const name = e?.name ?? "", message = String(e?.message ?? "");
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "not_found";
  if (name === "NotReadableError" || name === "AbortError" || /could not start video|allocate video|already in use|in use by another application|hardware error|device in use/i.test(message)) return "busy";
  if (/doesn't support camera|not supported/i.test(message)) return "unsupported";
  if (/https/i.test(message)) return "insecure";
  return "unknown";
}

/** What to tell the seller, with the step that actually fixes it. Never claims another device holds the camera. */
export function cameraHelp(problem: CameraProblem): { title: string; steps: string[] } {
  switch (problem) {
    case "blocked": return { title: "Camera permission is blocked", steps: ["Tap the camera or lock icon in the address bar and allow the camera.", "Then tap Reconnect."] };
    case "not_found": return { title: "That camera was not found", steps: ["Check that it is plugged in and switched on.", "Tap Reconnect, or use Replace to pick another camera."] };
    case "busy": return { title: "The camera did not open", steps: ["Another program on this device is holding it: close OBS, a video call or another browser tab that shows this camera.", "Unplug the camera and plug it back in if it is a USB camera.", "Then tap Reconnect. Your show, other cameras, sound and chat keep running."] };
    case "unsupported": return { title: "This browser cannot use cameras", steps: ["Open the show in Chrome, Edge, Safari or Firefox."] };
    case "insecure": return { title: "Camera needs the secure address", steps: ["Open the show through its https address."] };
    case "limit": return { title: "Three cameras is the limit", steps: ["Remove one camera before adding another."] };
    default: return { title: "The camera could not be opened", steps: ["Tap Reconnect.", "If it keeps failing, use Replace to pick another camera."] };
  }
}
export const cameraHelpText = (problem: CameraProblem) => { const h = cameraHelp(problem); return `${h.title}. ${h.steps.join(" ")}`; };
