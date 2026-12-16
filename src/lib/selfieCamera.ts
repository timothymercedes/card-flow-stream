// Camera start-up rules and help text for Local Pickup in-app cameras (safety selfie, handover QR scan); browser-safe, no side effects.
export type CameraProblem = "denied" | "embedded" | "insecure" | "busy" | "missing" | "listed_unavailable" | "unsupported" | "failed";

/** Front camera first; a looser request only when the device can't match it (some webcams reject facingMode). */
export const SELFIE_CONSTRAINTS: MediaStreamConstraints[] = [
  { video: { facingMode: { ideal: "user" }, width: { ideal: 960 }, height: { ideal: 720 } }, audio: false },
  { video: true, audio: false },
];

export function cameraProblem(e: unknown, embedded: boolean): CameraProblem {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return embedded ? "embedded" : "denied";
  if (name === "SecurityError") return embedded ? "embedded" : "insecure";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
  // OverconstrainedError means a connected camera rejected one requested setting, never that there is no camera.
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") return "failed";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "missing";
  if (name === "TypeError") return embedded ? "embedded" : "unsupported";
  return "failed";
}

export function deviceKind(userAgent: string, maxTouchPoints: number): "iphone" | "android" | "desktop" {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "iphone";
  if (/Android/i.test(userAgent)) return "android";
  return "desktop";
}

/** Rear camera for scanning the buyer's handover QR code. */
export const SCAN_CONSTRAINTS: MediaStreamConstraints[] = [
  { video: { facingMode: { ideal: "environment" } }, audio: false },
  { video: true, audio: false },
];

export const CAMERA_HOW_TO_ALLOW: Record<ReturnType<typeof deviceKind>, string> = {
  iphone: "On iPhone: tap “aA” (or the camera icon) in Safari's address bar → Website Settings → Camera → Allow. If it's still blocked, open Settings → Safari → Camera → Allow, then come back and tap Try again.",
  android: "On Android: tap the lock icon next to the web address in Chrome → Permissions → Camera → Allow. If it's still blocked, open Settings → Apps → Chrome → Permissions → Camera → Allow, then tap Try again.",
  desktop: "On a computer: click the camera or lock icon at the left or right of the address bar → Camera → Allow, then tap Try again. On a Mac, also check System Settings → Privacy & Security → Camera for your browser.",
};

export const CAMERA_PROBLEM_TEXT: Record<CameraProblem, string> = {
  denied: "Camera permission is turned off for PullBid Live.",
  embedded: "The camera can't open inside this embedded window.",
  insecure: "The camera only works on the secure (https) PullBid Live address.",
  busy: "Another app or browser tab is using your camera. Close it (for example a video call), then tap Try again.",
  missing: "Your browser reports no camera on this device. Check the camera is plugged in and switched on, then tap Try again.",
  listed_unavailable: "Your camera is connected but the browser couldn't open it. Close other apps or tabs using it (video calls, another PullBid Live tab), check your computer's camera privacy setting, then tap Try again.",
  unsupported: "This browser can't open the camera. Use Safari on iPhone, Chrome on Android, or Chrome, Edge, Safari or Firefox on a computer.",
  failed: "The camera didn't start. Tap Try again.",
};

/** Video inputs the browser reports; before permission their labels are blank but each connected camera is still listed. */
export async function videoInputIds(): Promise<string[] | null> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === "videoinput").map((d) => d.deviceId);
  } catch { return null; }
}

/**
 * "No camera" is shown only when the browser lists no video input at all. When a camera is listed but would not open,
 * the problem is that it would not start (busy, blocked by the computer's own privacy setting, or a driver issue).
 */
export function confirmMissing(problem: CameraProblem, videoInputs: string[] | null): CameraProblem {
  if (problem !== "missing") return problem;
  return videoInputs && videoInputs.length > 0 ? "listed_unavailable" : "missing";
}

/** The browser's own error name and message, kept for the screen and the console so a failure is never guessed. */
export function cameraErrorDetail(e: unknown): string {
  const err = e as { name?: string; message?: string } | null;
  const name = err?.name || "Error";
  const msg = (err?.message || "").slice(0, 160);
  return msg ? `${name}: ${msg}` : name;
}
