import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getPickupsFn } from "@/lib/pickupCenter.functions";
import type { PickupSummary } from "@/lib/pickupCenter";

/** The caller's Local Pickup summaries keyed by order, so My Purchases and Seller Hub show the same card as the Pickup Center. */
export function usePickupSummaries(enabled = true) {
  const read = useServerFn(getPickupsFn);
  const [map, setMap] = useState<Record<string, PickupSummary>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    read().then((r) => { if (live) setMap(Object.fromEntries(r.pickups.map((p) => [p.orderId, p]))); }).catch(() => {});
    return () => { live = false; };
  }, [enabled, tick, read]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { map, reload };
}
