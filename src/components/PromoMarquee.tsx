import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowRight, Pause, Play, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { memberRoles } from "@/lib/memberRoles";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import {
  PROMO_ANNOUNCEMENT_CTA, PROMO_ANNOUNCEMENT_LINES, PROMO_PAUSED_KEY, PROMO_PREVIEW_KEY, PROMO_PREVIEW_PARAM, PROMO_PREVIEW_VALUE,
  PROMO_TERMS_PATH, promoAnnouncementVisible, promoFigures, promoQuietPath,
} from "@/lib/promoAnnouncement";
import { promoAnnouncementQuery } from "@/lib/promoAnnouncement.functions";

/** True only for the Owner who asked for the preview in the address; kept for the tab, never for members. */
function useOwnerPreview(userId: string | undefined, search: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    try {
      if (new URLSearchParams(search).get(PROMO_PREVIEW_PARAM) === PROMO_PREVIEW_VALUE) sessionStorage.setItem(PROMO_PREVIEW_KEY, "1");
      if (!userId || sessionStorage.getItem(PROMO_PREVIEW_KEY) !== "1") { setOn(false); return; }
    } catch { setOn(false); return; }
    void memberRoles(userId).then((roles) => { if (live) setOn(roles.includes("owner")); });
    return () => { live = false; };
  }, [userId, search]);
  return on;
}

/**
 * Seller launch promotion strip above the main navigation. Shown only while the promotion and real seller
 * sales are both switched on (src/lib/promoAnnouncement.ts); its wording and figures come from the
 * promotion's own constants. Scrolls right to left, stops on hover, focus or the Pause button, and is a
 * plain wrapped line for anyone who prefers reduced motion.
 */
export function PromoMarquee() {
  useTxLanguage();
  const { user } = useAuth();
  const loc = useLocation();
  const { data } = useQuery(promoAnnouncementQuery);
  const preview = useOwnerPreview(user?.id, loc.searchStr) && !promoQuietPath(loc.pathname);
  const [paused, setPaused] = useState(false);
  useEffect(() => { try { setPaused(localStorage.getItem(PROMO_PAUSED_KEY) === "1"); } catch { /* storage unavailable */ } }, []);
  const live = promoAnnouncementVisible({ state: data, now: Date.now(), path: loc.pathname });
  if (!live && !preview) return null;

  const figures = promoFigures();
  const lines = PROMO_ANNOUNCEMENT_LINES.map((line) => tx(line, figures));
  const label = tx("Seller launch offer");
  const toggle = () => setPaused((was) => {
    try { localStorage.setItem(PROMO_PAUSED_KEY, was ? "0" : "1"); } catch { /* lasts for this visit */ }
    return !was;
  });
  const copy = (hidden: boolean) => (
    <span className="promo-copy" aria-hidden={hidden || undefined}>
      {lines.map((line) => (
        <span key={line} className="promo-line"><Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{line}</span>
      ))}
    </span>
  );
  return (
    <aside className="promo-marquee" aria-label={label} data-testid="promo-marquee" data-paused={paused} data-preview={!live || undefined}>
      {!live && <span className="promo-preview-tag">{tx("Owner preview: members cannot see this yet")}</span>}
      <div className="promo-viewport">
        <div className="promo-track" data-testid="promo-track">{copy(false)}{copy(true)}</div>
      </div>
      <Link to={PROMO_TERMS_PATH} className="promo-cta" data-testid="promo-cta" aria-label={`${label}: ${tx(PROMO_ANNOUNCEMENT_CTA)}`}>
        <span className="max-sm:hidden">{tx(PROMO_ANNOUNCEMENT_CTA)}</span><span className="sm:hidden">{tx("Terms")}</span><ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </Link>
      <button type="button" className="promo-toggle" onClick={toggle} aria-pressed={paused} data-testid="promo-toggle"
        aria-label={paused ? tx("Play the scrolling announcement") : tx("Pause the scrolling announcement")}>
        {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
    </aside>
  );
}
