import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getBazaarCheckoutStatus } from "@/lib/bazaarCheckout.functions";

export type BazaarCheckoutStatus = { environment: "sandbox" | "live" | null; open: boolean };

/**
 * Which payment account PB Bazaar uses at this address and whether checkout may start, as the server says.
 * Null while the answer is on its way; a failed lookup is "closed", never a guess and never test mode.
 */
export function useBazaarCheckoutStatus(): BazaarCheckoutStatus | null {
  const read = useServerFn(getBazaarCheckoutStatus);
  const [status, setStatus] = useState<BazaarCheckoutStatus | null>(null);
  useEffect(() => {
    let active = true;
    void read().then((s) => { if (active) setStatus(s); }).catch(() => { if (active) setStatus({ environment: null, open: false }); });
    return () => { active = false; };
  }, [read]);
  return status;
}
