import { useEffect, useState } from "react";
import { Check, Palette, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { previewAppearance, useSiteAppearance } from "@/hooks/useSiteAppearance";
import { useAccountSyncStatus } from "@/hooks/useAccountSync";
import { ACCENTS, BACKGROUNDS, DEFAULT_APPEARANCE, GLOW_LEVELS, MODES, backgroundIsDark, isDefaultAppearance, sameAppearance, validHex, type AccentKey, type BackgroundKey, type SiteAppearance } from "@/lib/siteAppearance";
import { tx } from "@/lib/phase2Text";

const MODE_LABEL = { dark: "Dark", light: "Light", auto: "Auto (follow my device)" } as const;
const GLOW_LABEL = { off: "Off", soft: "Soft", medium: "Medium", strong: "Strong" } as const;

/** Colours for the whole site: tried live on this page, kept only when the member saves. */
export function AppearanceTheme({ userId }: { userId: string }) {
  const { look, save, ready } = useSiteAppearance(userId);
  const sync = useAccountSyncStatus();
  const [draft, setDraft] = useState<SiteAppearance>(look);
  const [accentHex, setAccentHex] = useState("");
  const [backgroundHex, setBackgroundHex] = useState("");
  useEffect(() => { if (ready) { setDraft(look); setAccentHex(look.accentHex ?? ""); setBackgroundHex(look.backgroundHex ?? ""); } }, [look, ready]);
  const changed = !sameAppearance(draft, look);
  // The whole page is the live preview; leaving without saving returns to the saved look.
  useEffect(() => { previewAppearance(changed ? draft : null); }, [draft, changed]);
  useEffect(() => () => previewAppearance(null), []);

  const pickBackground = (background: BackgroundKey, hex: string | null) =>
    setDraft((d) => ({ ...d, background, backgroundHex: hex, mode: backgroundIsDark(background, hex) ? "dark" : "light" }));
  const customAccent = (value: string) => { setAccentHex(value); if (validHex(value)) setDraft((d) => ({ ...d, accent: "custom", accentHex: value })); };
  const customBackground = (value: string) => { setBackgroundHex(value); if (validHex(value)) pickBackground("custom", value); };
  const onSave = () => {
    if (save(draft)) toast.success(sync === "off" || sync === "error" ? tx("Appearance saved on this device.") : tx("Appearance saved. It follows your account to your other devices."));
    else toast.error(tx("Your appearance could not be saved. Please try again."));
  };
  const onDefault = () => {
    if (save(DEFAULT_APPEARANCE)) { setDraft(DEFAULT_APPEARANCE); setAccentHex(""); setBackgroundHex(""); toast.success(tx("Official black and gold look restored.")); }
    else toast.error(tx("Your appearance could not be saved. Please try again."));
  };
  const group = "mt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground";
  const choice = "appearance-choice rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold";
  return (
    <section aria-labelledby="site-colors" className="pb-panel p-4 sm:p-5" data-testid="appearance-theme">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
        <Palette className="mt-0.5 h-5 w-5 text-primary" aria-hidden />
        <div className="min-w-0">
          <h2 id="site-colors" className="text-base font-bold">{tx("Colors and theme")}</h2>
          <p className="text-xs text-muted-foreground">{tx("Choose your own colors for every PullBid Live page. Only you see them. Live, money and warning colors always stay the same.")}</p>
        </div>
      </div>

      <h3 className={group}>{tx("Theme")}</h3>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={tx("Theme")}>
        {MODES.map((mode) => (
          <button key={mode} type="button" className={choice} aria-pressed={draft.mode === mode} onClick={() => setDraft((d) => ({ ...d, mode }))}>{tx(MODE_LABEL[mode])}</button>
        ))}
      </div>

      <h3 className={group}>{tx("Accent color")}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-2.5" role="group" aria-label={tx("Accent color")}>
        {(Object.keys(ACCENTS) as Exclude<AccentKey, "custom">[]).map((key) => (
          <button key={key} type="button" className="appearance-swatch" style={{ background: ACCENTS[key].color }} title={tx(ACCENTS[key].label)} aria-label={tx(ACCENTS[key].label)} aria-pressed={draft.accent === key} onClick={() => setDraft((d) => ({ ...d, accent: key, accentHex: null }))} />
        ))}
        <label className="grid grid-cols-[auto_auto] items-center gap-2 text-xs font-semibold text-muted-foreground">
          <span>{tx("Custom HEX")}</span>
          <span className="flex items-center gap-1.5">
            <input type="color" aria-label={tx("Pick a custom accent color")} value={validHex(accentHex) ? accentHex : "#d4af37"} onChange={(e) => customAccent(e.target.value)} className="h-9 w-9 cursor-pointer rounded-md border border-input bg-transparent p-0.5" />
            <input type="text" inputMode="text" maxLength={7} placeholder="#D4AF37" aria-label={tx("Custom accent HEX code")} value={accentHex} onChange={(e) => customAccent(e.target.value.trim())} className="h-9 w-24 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
          </span>
        </label>
      </div>
      {accentHex !== "" && !validHex(accentHex) && <p className="mt-1 text-xs text-destructive">{tx("Enter a HEX code like #D4AF37.")}</p>}

      <h3 className={group}>{tx("Background")}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-2.5" role="group" aria-label={tx("Background")}>
        {(Object.keys(BACKGROUNDS) as Exclude<BackgroundKey, "custom">[]).map((key) => {
          const item = BACKGROUNDS[key];
          return <button key={key} type="button" className="appearance-swatch" style={{ background: "gradient" in item ? item.gradient : item.color }} title={tx(item.label)} aria-label={tx(item.label)} aria-pressed={draft.background === key} onClick={() => pickBackground(key, null)} />;
        })}
        <label className="grid grid-cols-[auto_auto] items-center gap-2 text-xs font-semibold text-muted-foreground">
          <span>{tx("Custom HEX")}</span>
          <span className="flex items-center gap-1.5">
            <input type="color" aria-label={tx("Pick a custom background color")} value={validHex(backgroundHex) ? backgroundHex : "#0b0b0b"} onChange={(e) => customBackground(e.target.value)} className="h-9 w-9 cursor-pointer rounded-md border border-input bg-transparent p-0.5" />
            <input type="text" maxLength={7} placeholder="#0B0B0B" aria-label={tx("Custom background HEX code")} value={backgroundHex} onChange={(e) => customBackground(e.target.value.trim())} className="h-9 w-24 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
          </span>
        </label>
      </div>
      {backgroundHex !== "" && !validHex(backgroundHex) && <p className="mt-1 text-xs text-destructive">{tx("Enter a HEX code like #D4AF37.")}</p>}
      <p className="mt-1.5 text-xs text-muted-foreground">{tx("Cream, White and light custom colors switch to the Light theme; dark backgrounds switch to Dark.")}</p>

      <h3 className={group}>{tx("Glow intensity")}</h3>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={tx("Glow intensity")}>
        {GLOW_LEVELS.map((glow) => (
          <button key={glow} type="button" className={choice} aria-pressed={draft.glow === glow} onClick={() => setDraft((d) => ({ ...d, glow }))}>{tx(GLOW_LABEL[glow])}</button>
        ))}
      </div>

      <h3 className={group}>{tx("Live preview")}</h3>
      <div className="pb-hero mt-2 p-4" data-testid="appearance-preview">
        <p className="gold-text text-lg font-extrabold">PullBid Live</p>
        <p className="text-sm text-muted-foreground">{tx("This page already shows your choices. Other pages change after you save.")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-primary px-3 py-1.5 text-sm font-bold text-primary-foreground shadow-[var(--shadow-primary)]">{tx("Button")}</span>
          <span className="pb-card rare-glow px-3 py-1.5 text-sm font-semibold">{tx("Card")}</span>
          <span className="rounded-full bg-live px-2.5 py-1 text-xs font-bold text-live-foreground">LIVE</span>
          <span className="text-sm font-bold text-money-in">+$25.00</span>
        </div>
      </div>

      <p className="mt-3 text-xs font-semibold" role="status" data-testid="appearance-status">
        {changed ? tx("Previewing — not saved yet.") : isDefaultAppearance(look) ? tx("You are using the official black and gold look.") : tx("Saved. This is the look you see on every page.")}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={!changed} onClick={onSave}><Check className="h-4 w-4" /> {tx("Save")}</Button>
        <Button size="sm" variant="outline" disabled={!changed} onClick={() => { setDraft(look); setAccentHex(look.accentHex ?? ""); setBackgroundHex(look.backgroundHex ?? ""); }}>{tx("Reset")}</Button>
        <Button size="sm" variant="outline" disabled={isDefaultAppearance(look) && !changed} onClick={onDefault}><RotateCcw className="h-4 w-4" /> {tx("Restore Default Colors")}</Button>
      </div>
    </section>
  );
}
