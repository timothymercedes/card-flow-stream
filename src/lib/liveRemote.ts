// Companion Mode camera control: the host's second device (usually the phone) sees the cameras of the device
// that broadcasts the show and asks it to change the layout, the main camera or the microphone. Nothing here can
// start, stop or take over a broadcast. The two devices talk on a channel whose name is derived from the show's
// private broadcast address, which only the host's own signed-in devices can read, so no other member can find it.

export type RemoteScene = "solo" | "split" | "grid";
export type RemoteCamera = { key: string; name: string; state: string; stateLabel: string; main: boolean };
export type RemoteState = { scene: RemoteScene | "freeform"; micMuted: boolean; micAvailable: boolean; cameras: RemoteCamera[] };
export type RemoteCommand =
  | { kind: "hello" }
  | { kind: "scene"; scene: RemoteScene }
  | { kind: "main"; key: string }
  | { kind: "mic"; muted: boolean };

const SCENES: readonly string[] = ["solo", "split", "grid"];
const KEY = /^[A-Za-z0-9:_-]{1,80}$/;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Only the four known requests are accepted; anything else is ignored by the broadcasting device. */
export function parseRemoteCommand(value: unknown): RemoteCommand | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  switch (v["kind"]) {
    case "hello": return { kind: "hello" };
    case "scene": return typeof v["scene"] === "string" && SCENES.includes(v["scene"]) ? { kind: "scene", scene: v["scene"] as RemoteScene } : null;
    case "main": return typeof v["key"] === "string" && KEY.test(v["key"]) ? { kind: "main", key: v["key"] } : null;
    case "mic": return typeof v["muted"] === "boolean" ? { kind: "mic", muted: v["muted"] } : null;
    default: return null;
  }
}

export function parseRemoteState(value: unknown): RemoteState | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const scene = v["scene"];
  if (typeof scene !== "string" || !(SCENES.includes(scene) || scene === "freeform") || !Array.isArray(v["cameras"])) return null;
  const cameras: RemoteCamera[] = [];
  for (const raw of v["cameras"].slice(0, 12)) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    if (typeof c["key"] !== "string" || !KEY.test(c["key"])) continue;
    cameras.push({ key: c["key"], name: text(c["name"], 60) || `Camera ${cameras.length + 1}`, state: text(c["state"], 20), stateLabel: text(c["stateLabel"], 30), main: c["main"] === true });
  }
  return { scene: scene as RemoteState["scene"], micMuted: v["micMuted"] === true, micAvailable: v["micAvailable"] === true, cameras };
}

/** A main-camera request for a camera the broadcasting device does not have is ignored. */
export function commandApplies(command: RemoteCommand, cameraKeys: readonly string[]): boolean {
  return command.kind !== "main" || cameraKeys.includes(command.key);
}

/** The private channel name; null when this device has no private broadcast address (not the host, or OBS). */
export async function remoteTopic(streamId: string, secret: string | null | undefined): Promise<string | null> {
  if (!secret || !streamId || typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pb-live-remote|${streamId}|${secret}`));
  return `live-remote-${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
