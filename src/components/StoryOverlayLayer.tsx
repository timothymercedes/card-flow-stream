import type { CSSProperties } from "react";
import type { StoryOverlay } from "@/lib/stories";

// One renderer for story text, stickers and drawings, shared by the Story Studio and the viewer
// so a story looks the same while editing and after posting. Sizes follow the stage width.

function readable(hex: string) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#0b0f14" : "#ffffff";
}

export function overlayBoxStyle(o: StoryOverlay): CSSProperties {
  return { left: `${o.x}%`, top: `${o.y}%`, transform: `translate(-50%, -50%) rotate(${o.r ?? 0}deg) scale(${o.s ?? 1})` };
}

export function overlayTextStyle(o: StoryOverlay): CSSProperties {
  const color = o.c ?? "#ffffff", look = o.f ?? "box";
  const base: CSSProperties = { fontSize: "5.2cqw", lineHeight: 1.25, fontWeight: 800, whiteSpace: "pre-wrap", overflowWrap: "anywhere", textAlign: "center", maxWidth: "84cqw", display: "block", width: "max-content" };
  if (look === "plain") return { ...base, color, textShadow: "0 0.3cqw 1.2cqw rgba(0,0,0,0.75)" };
  if (look === "fill") return { ...base, color: readable(color), background: color, padding: "1.2cqw 2.6cqw", borderRadius: "2cqw" };
  return { ...base, color, background: "rgba(0,0,0,0.6)", padding: "1.2cqw 2.6cqw", borderRadius: "2cqw" };
}

export function OverlayContent({ o }: { o: StoryOverlay }) {
  if (o.kind === "sticker") return <span style={{ fontSize: "12cqw", lineHeight: 1, display: "block" }}>{o.value}</span>;
  return <span style={overlayTextStyle(o)}>{o.value}</span>;
}

export function DrawStroke({ o }: { o: StoryOverlay }) {
  return (
    <svg viewBox="0 0 900 1600" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
      <path d={o.value} fill="none" stroke={o.c ?? "#ffffff"} strokeWidth={o.w ?? 10} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Read-only layer for the viewer. The parent must be the 9:16 stage with the `@container` class. */
export function StoryOverlayLayer({ overlays }: { overlays: StoryOverlay[] }) {
  return (
    <>
      {overlays.map((o, i) => o.kind === "bg" ? null : o.kind === "draw" ? <DrawStroke key={i} o={o} /> : (
        <div key={i} className="pointer-events-none absolute" style={overlayBoxStyle(o)}><OverlayContent o={o} /></div>
      ))}
    </>
  );
}
