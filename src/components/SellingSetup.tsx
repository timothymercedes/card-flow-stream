import { useCallback, useEffect, useState } from "react";
import { SellerAgreementGate } from "@/components/SellerAgreementGate";
import { SellerVerificationGate } from "@/components/SellerVerificationGate";

type Pending = { run: () => void; done: boolean };

function Cleared({ onReady }: { onReady: () => void }) {
  useEffect(() => { onReady(); }, [onReady]);
  return null;
}

/**
 * Store setup asked at the moment a member starts selling, taking offers or trading, never for keeping an item.
 * `requireSelling(run)` runs `run` straight away for a member who accepted the current Seller Agreement and finished
 * Stripe seller setup; otherwise it shows those two steps and runs `run` once both are done. Render `element` once.
 */
export function useSellingSetup() {
  const [pending, setPending] = useState<Pending | null>(null);
  const requireSelling = useCallback((run: () => void) => setPending({ run, done: false }), []);
  const close = useCallback(() => setPending(null), []);
  const ready = useCallback(() => {
    if (!pending || pending.done) return;
    pending.done = true;
    setPending(null);
    pending.run();
  }, [pending]);
  const element = pending ? (
    <SellerAgreementGate force onDismiss={close}>
      <SellerVerificationGate onDismiss={close}>
        <Cleared onReady={ready} />
      </SellerVerificationGate>
    </SellerAgreementGate>
  ) : null;
  return { requireSelling, element };
}
