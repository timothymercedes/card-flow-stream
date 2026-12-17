import type { CSSProperties } from "react";
import { brandMark as logo } from "@/lib/brand";
import { departmentPhotography } from "@/lib/departmentPhotography";
import { LAUNCH_COPY, storeCtas, type LaunchCampaign } from "@/lib/launchCampaign";

export type CreativeFormat = "hero" | "square" | "story";
export const CREATIVE_SIZES: Record<CreativeFormat, { w: number; h: number; name: string }> = {
  hero: { w: 1600, h: 900, name: "Website hero (16:9)" },
  square: { w: 1080, h: 1080, name: "Social square (1:1)" },
  story: { w: 1080, h: 1920, name: "Story / reel cover (9:16)" },
};
const TILES = [
  ["automotive", "Automotive"], ["electronics", "Electronics"], ["fashion", "Fashion"],
  ["tools", "Tools"], ["collectibles", "Cards & Collectibles"], ["home", "Home & Living"],
] as const;
// Every size is in container-width units so one creative renders identically at any scale.
const u = (n: number) => `${n}cqw`;

function Tile({ k, label, size }: { k: string; label: string; size: number }) {
  return (
    <div style={{ position: "relative", borderRadius: u(size * 0.09), overflow: "hidden", border: "1px solid var(--border)", aspectRatio: "4 / 3", boxShadow: "var(--shadow-lg)" }}>
      <img src={departmentPhotography[k]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      <div style={{ position: "absolute", inset: "auto 0 0 0", padding: `${u(size * 0.22)} ${u(size * 0.08)} ${u(size * 0.06)}`, background: "linear-gradient(180deg, transparent, color-mix(in oklab, var(--background) 92%, transparent))", fontSize: u(size * 0.085), fontWeight: 700 }}>{label}</div>
    </div>
  );
}
function Badges({ campaign, size, stack }: { campaign: LaunchCampaign; size: number; stack?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: stack ? "column" : "row", gap: u(size * 0.6) }}>
      {storeCtas(campaign).map((c) => (
        <div key={c.store} style={{ border: "1px solid var(--border)", background: "color-mix(in oklab, var(--card) 85%, transparent)", borderRadius: u(size * 0.7), padding: `${u(size * 0.55)} ${u(size * 1.1)}`, lineHeight: 1.15 }}>
          <div style={{ fontSize: u(size * 0.62), color: "var(--warning)", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{c.note}</div>
          <div style={{ fontSize: u(size), fontWeight: 800 }}>{c.label}</div>
        </div>
      ))}
    </div>
  );
}
function Brand({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: u(size * 0.35) }}>
      <img src={logo} alt="" style={{ width: u(size * 1.5), height: u(size * 1.5), objectFit: "contain" }} />
      <div style={{ fontSize: u(size), fontWeight: 900, letterSpacing: "0.02em" }}>PULL<span style={{ color: "var(--primary)" }}>BID</span> <span style={{ color: "var(--live)" }}>LIVE</span></div>
    </div>
  );
}
const eyebrow = (size: number): CSSProperties => ({ display: "inline-flex", alignItems: "center", gap: u(size * 0.5), alignSelf: "flex-start", border: "1px solid color-mix(in oklab, var(--primary) 55%, transparent)", color: "var(--primary)", borderRadius: u(size * 2), padding: `${u(size * 0.4)} ${u(size)}`, fontSize: u(size), fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase" });
const dot = (size: number): CSSProperties => ({ width: u(size * 0.6), height: u(size * 0.6), borderRadius: "50%", background: "var(--live)" });

export function LaunchCreative({ format, campaign }: { format: CreativeFormat; campaign: LaunchCampaign }) {
  const { w, h } = CREATIVE_SIZES[format];
  const frame: CSSProperties = {
    containerType: "inline-size", aspectRatio: `${w} / ${h}`, width: "100%", position: "relative", overflow: "hidden",
    color: "var(--foreground)", backgroundColor: "var(--background)",
    backgroundImage: "radial-gradient(60% 50% at 85% 10%, color-mix(in oklab, var(--primary) 28%, transparent), transparent 70%), radial-gradient(55% 45% at 5% 100%, color-mix(in oklab, var(--live) 24%, transparent), transparent 70%)",
  };
  const muted: CSSProperties = { color: "var(--muted-foreground)" };
  if (format === "hero") {
    return (
      <div data-creative="hero" style={frame}>
        <div style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: u(3), padding: u(4.5), alignItems: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: u(1.6) }}>
            <Brand size={1.5} />
            <div style={eyebrow(0.95)}><span style={dot(0.95)} />{LAUNCH_COPY.eyebrow}</div>
            <div style={{ fontSize: u(4.3), fontWeight: 900, lineHeight: 1.04, letterSpacing: "-0.02em" }}>{LAUNCH_COPY.shortHeadline}</div>
            <div style={{ fontSize: u(1.45), lineHeight: 1.4, ...muted }}>Live shopping, real-time auctions and marketplace discovery across many categories.</div>
            <Badges campaign={campaign} size={1.25} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: u(1.1), transform: "rotate(-3deg)" }}>
            {TILES.map(([k, l]) => <Tile key={k} k={k} label={l} size={18} />)}
          </div>
        </div>
      </div>
    );
  }
  const story = format === "story";
  const copy = story ? LAUNCH_COPY.social.story : LAUNCH_COPY.social.square;
  return (
    <div data-creative={format} style={frame}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: story ? `${u(13)} ${u(7)} ${u(11)}` : u(6.5), gap: u(3) }}>
        <Brand size={story ? 4.2 : 3.4} />
        <div style={{ display: "flex", flexDirection: "column", gap: u(story ? 4 : 2.6) }}>
          <div style={eyebrow(story ? 2.5 : 2.1)}><span style={dot(story ? 2.5 : 2.1)} />{copy.sub}</div>
          <div style={{ fontSize: u(story ? 10 : 7.6), fontWeight: 900, lineHeight: 1.03, letterSpacing: "-0.02em" }}>{copy.headline}</div>
          {story && <div style={{ fontSize: u(3.6), lineHeight: 1.35, ...muted }}>Marketplace · PB Store · PB Bazaar · Flex Live</div>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: story ? "1fr 1fr" : "repeat(3, 1fr)", gap: u(story ? 2.4 : 1.8) }}>
          {(story ? [TILES[0], TILES[1], TILES[2], TILES[4]] : TILES.slice(0, 3)).map(([k, l]) => <Tile key={k} k={k} label={l} size={story ? 40 : 28} />)}
        </div>
        <div style={{ display: "flex", flexDirection: story ? "column" : "row", alignItems: story ? "stretch" : "center", justifyContent: "space-between", gap: u(3) }}>
          <Badges campaign={campaign} size={story ? 3.6 : 2.5} />
          <div style={{ fontSize: u(story ? 3.4 : 2.4), fontWeight: 700, ...muted }}>pullbidlive.com</div>
        </div>
      </div>
    </div>
  );
}
