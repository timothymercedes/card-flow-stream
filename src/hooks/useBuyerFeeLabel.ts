import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getBuyerFeeLabel } from "@/lib/buyerFeeLabel.functions";
import { DEFAULT_BUYER_FEE_LABEL, type BuyerFeeLabel } from "@/lib/buyerFeeLabel";

/** The Owner's chosen name for the buyer's card processing line; the compliant name while it loads or cannot be read. */
export function useBuyerFeeLabel(): BuyerFeeLabel {
  const load = useServerFn(getBuyerFeeLabel);
  const q = useQuery({ queryKey: ["buyer-fee-label"], queryFn: () => load(), staleTime: 5 * 60_000, retry: false });
  return q.data?.label ?? DEFAULT_BUYER_FEE_LABEL;
}
