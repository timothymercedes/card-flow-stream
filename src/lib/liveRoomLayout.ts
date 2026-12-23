// How the live room divides the screen. Every part (video, chat, auction controls, seller tools) gets its own
// box worked out here, so nothing is positioned over another part. Pure: no browser access, so it is tested directly.

export type RoomDevice = "phone" | "phone-landscape" | "tablet-portrait" | "tablet-landscape" | "desktop";
export type ChatMode = "hidden" | "compact" | "expanded";
export const CHAT_MODES: readonly ChatMode[] = ["compact", "expanded", "hidden"];

/** The kind of screen, from its size alone (rotating a device changes the answer, never the show). */
export function roomDevice(width: number, height: number): RoomDevice {
  const w = Math.max(1, width), h = Math.max(1, height);
  const short = Math.min(w, h), portrait = h >= w;
  if (short < 600) return portrait ? "phone" : "phone-landscape";
  if (portrait) return w < 1100 ? "tablet-portrait" : "desktop";
  return w <= 1366 && h <= 1024 ? "tablet-landscape" : "desktop";
}

/** Stacked: video on top, chat strip, controls below. Otherwise the chat is a column beside the video. */
export const stackedRoom = (device: RoomDevice) => device === "phone" || device === "tablet-portrait";

export const isChatMode = (v: unknown): v is ChatMode => v === "hidden" || v === "compact" || v === "expanded";
/** Phones and upright tablets start with the compact chat strip; the side column starts at full size. */
export const defaultChatMode = (device: RoomDevice): ChatMode => (stackedRoom(device) ? "compact" : "expanded");

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The least height the video keeps on a stacked screen, whatever the chat and the controls ask for. */
export function minVideoHeight(device: RoomDevice, viewportH: number): number {
  return Math.round(Math.max(device === "tablet-portrait" ? 0.38 * viewportH : 0.3 * viewportH, 170));
}

/**
 * Height of the chat strip on a stacked screen. The strip resizes the layout around it (the video gets what is
 * left); it never covers the video or the controls. Zero when hidden or when the chat sits in a side column.
 */
export function chatStripHeight(input: { mode: ChatMode; device: RoomDevice; viewportH: number; panelH: number }): number {
  if (input.mode === "hidden" || !stackedRoom(input.device)) return 0;
  const h = Math.max(1, input.viewportH);
  const tablet = input.device === "tablet-portrait";
  const wanted = input.mode === "compact" ? clamp(h * (tablet ? 0.2 : 0.24), 150, tablet ? 260 : 210) : clamp(h * (tablet ? 0.36 : 0.44), 220, 480);
  const room = h - Math.max(0, input.panelH) - minVideoHeight(input.device, h);
  return Math.round(Math.max(96, Math.min(wanted, room)));
}

export const SIDE_MIN = 260;
export const SIDE_MAX = 460;
/** Chat owns the majority of the side column; collapsing the dashboard frees still more. */
export function audienceHeightLimit(viewportH: number, showChat: boolean): number {
  const available = Math.max(0, viewportH - 72);
  return Math.floor(available * (showChat ? 0.38 : 1));
}
/** Width of the chat column beside the video (computer and landscape tablets); the viewer may drag it. */
export function sideWidth(input: { mode: ChatMode; device: RoomDevice; viewportW: number; preferred?: number | null }): number {
  if (input.mode === "hidden" || stackedRoom(input.device)) return 0;
  const base = input.device === "phone-landscape" ? 240 : input.device === "tablet-landscape" ? 300 : 320;
  if (input.device === "phone-landscape") return base;
  const most = Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(input.viewportW * 0.4)));
  const wanted = typeof input.preferred === "number" && Number.isFinite(input.preferred) ? input.preferred : base;
  return Math.round(clamp(input.mode === "compact" ? Math.min(wanted, SIDE_MIN) : wanted, SIDE_MIN, most));
}

export type Insets = { top: number; left: number; right: number; bottom: number };
/** The video's own box. `boxed` is false only for full-screen video and Flex rooms. */
export function videoInsets(input: { boxed: boolean; stacked: boolean; side: number; strip: number; panelH: number }): Insets {
  if (!input.boxed) return { top: 0, left: 0, right: 0, bottom: 0 };
  return { top: 0, left: 0, right: input.stacked ? 0 : input.side, bottom: Math.max(0, input.panelH) + (input.stacked ? input.strip : 0) };
}

/**
 * The picture in a Flex room, for the host and for viewers: beside the chat column and above the Flex controls, so
 * the whole camera layout is in view. Phone and upright-tablet chat have their own strip below the picture.
 */
export function flexVideoInsets(input: { stacked: boolean; side: number; panelH: number; device: RoomDevice; viewportH: number; strip?: number }): Insets {
  const most = Math.max(0, input.viewportH - minVideoHeight(input.device, input.viewportH));
  return { top: 0, left: 0, right: input.stacked ? 0 : Math.max(0, input.side), bottom: Math.round(Math.min(Math.max(0, input.panelH) + (input.stacked ? Math.max(0, input.strip ?? 0) : 0), most)) };
}

/** True when two boxes (left, top, width, height in px) share any area. Used by the layout tests. */
export function boxesOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
}
