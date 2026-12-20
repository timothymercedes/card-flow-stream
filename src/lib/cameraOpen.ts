// Opening a camera together with a microphone. Browsers refuse the whole request when either device is missing,
// blocked or busy, so a microphone problem used to be reported as a camera problem and the camera never opened.
// The camera is what buyers must see: it is opened even when the microphone cannot be, and the microphone's own
// problem is returned separately. Client-safe; the request function is passed in so the rules are tested without a camera.

export type MediaRequest = (constraints: MediaStreamConstraints) => Promise<MediaStream>;
export type CameraOpenResult = {
  stream: MediaStream;
  /** Set when sound was asked for but only the picture could be opened. */
  micError: unknown | null;
};

const errorName = (e: unknown) => String((e as { name?: unknown } | null)?.name ?? "");

/**
 * Opens `video` with `audio` when asked. If that fails, opens the picture alone: when that works the camera is
 * returned with the microphone's error; when it fails too, the camera's own error is thrown, so the message the
 * seller reads is about the device that really failed.
 */
export async function openCameraWithOptionalMic(
  request: MediaRequest,
  video: MediaTrackConstraints | boolean,
  audio: MediaTrackConstraints | boolean,
): Promise<CameraOpenResult> {
  if (!audio) return { stream: await request({ video, audio: false }), micError: null };
  let micError: unknown;
  try {
    return { stream: await request({ video, audio }), micError: null };
  } catch (first) {
    micError = first;
    // A saved microphone that is no longer connected: try the system's default microphone before giving up on sound.
    if (typeof audio === "object" && audio.deviceId !== undefined && (errorName(first) === "OverconstrainedError" || errorName(first) === "NotFoundError")) {
      const { deviceId: _saved, ...anyMic } = audio;
      try { return { stream: await request({ video, audio: anyMic }), micError: null }; } catch (second) { micError = second; }
    }
  }
  return { stream: await request({ video, audio: false }), micError };
}

export type MicProblem = "blocked" | "not_found" | "busy" | "unknown";
export function micProblem(error: unknown): MicProblem {
  const name = errorName(error);
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "not_found";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "unknown";
}
/** Said to the seller when the camera is on but there is no sound. */
export function micHelpText(problem: MicProblem): string {
  switch (problem) {
    case "blocked": return "Your camera is on, but the microphone is blocked. Allow the microphone from the lock icon in the address bar, then choose it under Microphone. Viewers hear no sound until then.";
    case "not_found": return "Your camera is on, but no microphone was found. Plug one in, then choose it under Microphone. Viewers hear no sound until then.";
    case "busy": return "Your camera is on, but the microphone did not open. Close other programs using it, then choose it under Microphone. Viewers hear no sound until then.";
    default: return "Your camera is on, but the microphone could not be opened. Choose one under Microphone. Viewers hear no sound until then.";
  }
}

type PermissionReader = { query(descriptor: { name: string }): Promise<{ state: string }> };
type DeviceLister = { enumerateDevices(): Promise<readonly { kind: string; label: string }[]> };
/**
 * What the browser itself says about a camera that would not open: its error, this site's camera permission and how
 * many cameras and microphones it offers. Shown to the seller beside the help text so the real refusal is known.
 * Device names are never included.
 */
export async function cameraFailureDetail(error: unknown, env: { permissions?: PermissionReader | undefined; mediaDevices?: DeviceLister | undefined }): Promise<string> {
  const e = error as { name?: unknown; message?: unknown } | null;
  const name = typeof e?.name === "string" && e.name ? e.name : "Error";
  const message = typeof e?.message === "string" ? e.message.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  let permission = "not reported";
  try { if (env.permissions) permission = (await env.permissions.query({ name: "camera" })).state; } catch { /* this browser does not report it */ }
  let devices = "not reported";
  try {
    if (env.mediaDevices) {
      const all = await env.mediaDevices.enumerateDevices();
      const cameras = all.filter((d) => d.kind === "videoinput"), mics = all.filter((d) => d.kind === "audioinput");
      devices = `cameras offered: ${cameras.length} (${cameras.filter((d) => d.label).length} readable), microphones offered: ${mics.length}`;
    }
  } catch { /* listing refused */ }
  return `${name}${message && message !== name ? `: ${message}` : ""} · camera permission for this site: ${permission} · ${devices}`;
}
