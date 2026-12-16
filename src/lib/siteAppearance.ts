// The member's own colours for the whole site (client-safe, pure). The official look — black with gold,
// medium glow — changes nothing; any other choice is a set of colour values the page root carries.
// Status colours (live red, money green, warnings, errors) are never part of a choice.
export const ACCENTS = {
  gold: { label: "Gold", color: "oklch(0.82 0.13 85)" },
  blue: { label: "Blue", color: "oklch(0.72 0.15 250)" },
  purple: { label: "Purple", color: "oklch(0.72 0.17 300)" },
  pink: { label: "Pink", color: "oklch(0.76 0.16 350)" },
  emerald: { label: "Emerald", color: "oklch(0.76 0.15 163)" },
  red: { label: "Red", color: "oklch(0.68 0.2 25)" },
  orange: { label: "Orange", color: "oklch(0.77 0.16 55)" },
  ice: { label: "Ice", color: "oklch(0.88 0.06 220)" },
} as const;
export type AccentKey = keyof typeof ACCENTS | "custom";

type Surface = { label: string; color: string; dark: boolean; gradient?: string };
export const BACKGROUNDS = {
  midnight: { label: "Midnight Black", color: "oklch(0.145 0.004 90)", dark: true },
  charcoal: { label: "Charcoal", color: "oklch(0.225 0.005 260)", dark: true },
  "midnight-blue": { label: "Midnight Blue", color: "oklch(0.17 0.035 260)", dark: true },
  "deep-purple": { label: "Deep Purple", color: "oklch(0.17 0.04 305)", dark: true },
  forest: { label: "Forest", color: "oklch(0.17 0.03 160)", dark: true },
  burgundy: { label: "Burgundy", color: "oklch(0.17 0.04 15)", dark: true },
  cream: { label: "Cream", color: "oklch(0.96 0.02 90)", dark: false },
  white: { label: "White", color: "oklch(0.985 0 0)", dark: false },
  "gradient-dusk": { label: "Gold Dusk", color: "oklch(0.15 0.01 80)", dark: true, gradient: "linear-gradient(160deg, oklch(0.2 0.04 80), oklch(0.13 0.005 90) 55%, oklch(0.16 0.03 300))" },
  "gradient-aurora": { label: "Aurora", color: "oklch(0.16 0.03 200)", dark: true, gradient: "linear-gradient(160deg, oklch(0.2 0.05 165), oklch(0.14 0.02 240) 55%, oklch(0.19 0.06 300))" },
  "gradient-royal": { label: "Royal", color: "oklch(0.16 0.04 290)", dark: true, gradient: "linear-gradient(160deg, oklch(0.21 0.07 300), oklch(0.13 0.02 270) 60%, oklch(0.17 0.05 250))" },
  "gradient-ocean": { label: "Ocean", color: "oklch(0.16 0.035 245)", dark: true, gradient: "linear-gradient(160deg, oklch(0.2 0.06 230), oklch(0.13 0.02 260) 60%, oklch(0.18 0.05 200))" },
} as const satisfies Record<string, Surface>;
export type BackgroundKey = keyof typeof BACKGROUNDS | "custom";

export const GLOW_LEVELS = ["off", "soft", "medium", "strong"] as const;
export type GlowLevel = (typeof GLOW_LEVELS)[number];
export const GLOW_STRENGTH: Record<GlowLevel, number> = { off: 0, soft: 0.5, medium: 1, strong: 1.7 };
export const MODES = ["dark", "light", "auto"] as const;
export type ThemeMode = (typeof MODES)[number];

export type SiteAppearance = { v: 1; mode: ThemeMode; accent: AccentKey; accentHex: string | null; background: BackgroundKey; backgroundHex: string | null; glow: GlowLevel };
export const DEFAULT_APPEARANCE: SiteAppearance = { v: 1, mode: "dark", accent: "gold", accentHex: null, background: "midnight", backgroundHex: null, glow: "medium" };

export const appearanceStorageKey = (userId: string) => `pb.appearance.v1.${userId}`;
export const APPEARANCE_LAST_KEY = "pb.appearance.last";
export const APPEARANCE_CHANGED = "pb:appearance-changed";
export const APPEARANCE_PREVIEW = "pb:appearance-preview";

export const validHex = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
/** Perceived brightness of a #rrggbb colour, 0 (black) to 1 (white). */
export function hexBrightness(hex: string): number {
  const channel = (i: number) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Anything stored or received becomes a look the site accepts; unknown parts fall back to the official look. */
export function normalizeAppearance(value: unknown): SiteAppearance {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const accentHex = validHex(raw["accentHex"]) ? raw["accentHex"].toLowerCase() : null;
  const backgroundHex = validHex(raw["backgroundHex"]) ? raw["backgroundHex"].toLowerCase() : null;
  const accent = raw["accent"] === "custom" ? (accentHex ? "custom" : "gold") : typeof raw["accent"] === "string" && raw["accent"] in ACCENTS ? (raw["accent"] as AccentKey) : "gold";
  const background = raw["background"] === "custom" ? (backgroundHex ? "custom" : "midnight") : typeof raw["background"] === "string" && raw["background"] in BACKGROUNDS ? (raw["background"] as BackgroundKey) : "midnight";
  return {
    v: 1,
    mode: MODES.includes(raw["mode"] as ThemeMode) ? (raw["mode"] as ThemeMode) : "dark",
    accent, accentHex: accent === "custom" ? accentHex : null,
    background, backgroundHex: background === "custom" ? backgroundHex : null,
    glow: GLOW_LEVELS.includes(raw["glow"] as GlowLevel) ? (raw["glow"] as GlowLevel) : "medium",
  };
}
export const sameAppearance = (a: SiteAppearance, b: SiteAppearance) => JSON.stringify(normalizeAppearance(a)) === JSON.stringify(normalizeAppearance(b));
export const isDefaultAppearance = (look: SiteAppearance) => sameAppearance(look, DEFAULT_APPEARANCE);

/** Whether a background choice is a dark one; picking it also picks the matching dark or light theme. */
export function backgroundIsDark(key: BackgroundKey, hex: string | null): boolean {
  if (key === "custom") return hex ? hexBrightness(hex) < 0.35 : true;
  return BACKGROUNDS[key].dark;
}

export type AppliedAppearance = { dark: boolean; glow: GlowLevel; gradient: boolean; vars: Record<string, string> };
const mix = (base: string, other: string, percent: number) => `color-mix(in oklab, ${base}, ${other} ${percent}%)`;

/** The colour values a look puts on the page root. The official look gives none, so the site stays exactly as designed. */
export function appearanceVars(input: SiteAppearance, systemDark: boolean): AppliedAppearance {
  const look = normalizeAppearance(input);
  const dark = look.mode === "dark" || (look.mode === "auto" && systemDark);
  const vars: Record<string, string> = {};
  // Background: a choice that does not fit the theme falls back to that theme's own surface.
  let surface: Surface = look.background === "custom" ? { label: "Custom", color: look.backgroundHex!, dark: backgroundIsDark("custom", look.backgroundHex) } : BACKGROUNDS[look.background];
  if (surface.dark !== dark) surface = dark ? BACKGROUNDS.midnight : BACKGROUNDS.white;
  const customAccent = look.accent === "custom" ? look.accentHex! : null;
  const accent = customAccent ?? ACCENTS[look.accent as keyof typeof ACCENTS].color;
  const accentChanged = look.accent !== "gold";
  const base = surface.color;
  if (dark && base !== BACKGROUNDS.midnight.color) {
    Object.assign(vars, {
      "--background": base, "--card": mix(base, "white", 5), "--popover": mix(base, "white", 6), "--secondary": mix(base, "white", 11),
      "--muted": mix(base, "white", 8), "--border": mix(base, "white", 16), "--input": mix(base, "white", 13),
      "--surface-1": mix(base, "white", 3), "--surface-2": mix(base, "white", 7), "--surface-3": mix(base, "white", 11),
      "--gradient-surface": `linear-gradient(180deg, ${mix(base, "white", 6)} 0%, ${mix(base, "white", 2)} 100%)`,
      "--accent": mix(base, accent, 16),
    });
  }
  if (!dark) {
    const ink = "oklch(0.2 0.02 260)";
    Object.assign(vars, {
      "--background": base, "--foreground": ink, "--card": mix(base, "white", 65), "--card-foreground": ink, "--popover": mix(base, "white", 85), "--popover-foreground": ink,
      "--secondary": mix(base, "black", 6), "--secondary-foreground": ink, "--muted": mix(base, "black", 5), "--muted-foreground": "oklch(0.42 0.02 260)",
      "--accent": mix(base, accent, 20), "--accent-foreground": ink, "--border": mix(base, "black", 14), "--input": mix(base, "black", 16),
      "--surface-1": mix(base, "black", 2), "--surface-2": mix(base, "black", 4), "--surface-3": mix(base, "black", 7),
      "--gradient-surface": `linear-gradient(180deg, ${mix(base, "white", 70)} 0%, ${mix(base, "white", 35)} 100%)`,
      "--shadow-card": "0 1px 2px rgb(0 0 0 / 0.06), 0 8px 24px -14px rgb(0 0 0 / 0.2)",
      "--shadow-md": "0 6px 18px -6px rgb(0 0 0 / 0.16), 0 2px 4px -2px rgb(0 0 0 / 0.08)",
      // On a light page the accent is deepened so text and buttons in it stay readable.
      "--primary": mix(accent, "black", 30), "--primary-foreground": "oklch(0.99 0 0)", "--primary-glow": accent, "--gold": mix(accent, "black", 30), "--ring": mix(accent, "black", 30),
    });
  } else if (accentChanged) {
    const lightAccent = customAccent ? hexBrightness(customAccent) > 0.3 : true;
    Object.assign(vars, {
      "--primary": accent, "--primary-foreground": lightAccent ? "oklch(0.16 0.01 260)" : "oklch(0.99 0 0)", "--primary-glow": mix(accent, "white", 25),
      "--gold": accent, "--gold-foreground": lightAccent ? "oklch(0.16 0.01 260)" : "oklch(0.99 0 0)", "--ring": accent,
      "--gradient-primary": `linear-gradient(135deg, ${mix(accent, "black", 12)}, ${mix(accent, "white", 25)})`,
      "--accent": mix(base, accent, 16),
    });
  }
  const strength = GLOW_STRENGTH[look.glow];
  if (look.glow !== "medium" || accentChanged || !dark) {
    vars["--glow"] = String(strength);
    vars["--shadow-primary"] = strength === 0 ? "none" : `0 10px ${Math.round(30 * strength)}px -10px ${mix("transparent", accent, Math.min(90, Math.round(40 * strength)))}`;
  }
  if (surface.gradient) vars["--app-gradient"] = surface.gradient;
  return { dark, glow: look.glow, gradient: !!surface.gradient, vars };
}
