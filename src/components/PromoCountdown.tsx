import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { promoCountdown, soonestEnd } from "@/lib/homeRows";

/**
 * Re-renders the caller the moment the soonest running promotion ends, so an expired promotion leaves the
 * screen without a refresh. The end times come from the server; nothing here can extend one.
 */
export function useExpiryTick(ends: ReadonlyArray<string | null | undefined>): number {
  const [now, setNow] = useState(() => Date.now());
  const next = soonestEnd(ends, now);
  useEffect(() => {
    if (!next) return;
    const id = setTimeout(() => setNow(Date.now()), Math.min(Math.max(250, Date.parse(next) - Date.now() + 250), 2_000_000_000));
    return () => clearTimeout(id);
  }, [next]);
  return now;
}

/** A live "Ends in …" label for one promotion; it shows nothing once the promotion has run out. */
export function PromoCountdown({ endsAt, className = "", prefix, short = false }: { endsAt: string | null | undefined; className?: string; /** For a group: "Next ends in …". */ prefix?: string; /** Only the time left, for a small picture. */ short?: boolean }) {
  const [now, setNow] = useState<number | null>(null); // set after mount, so server and browser output match
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const text = now === null ? null : promoCountdown(endsAt, now);
  if (!text) return null;
  return <span data-testid="promo-countdown" className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold tabular-nums text-gold ${className}`}>{!short && <Clock className="h-3 w-3" aria-hidden="true" />}{short ? text.replace("Ends in ", "") : prefix ? text.replace("Ends in", prefix) : text}</span>;
}
