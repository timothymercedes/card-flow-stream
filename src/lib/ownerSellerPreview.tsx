import { createContext, useContext, type ReactNode } from "react";
import type { getOwnerSellerPreview } from "./ownerSellerPreview.functions";
export type OwnerSellerInspection = Awaited<ReturnType<typeof getOwnerSellerPreview>>;
const Inspection = createContext<OwnerSellerInspection | null>(null);
export const useOwnerSellerInspection = () => useContext(Inspection);
export function OwnerSellerInspectionProvider({ data, children }: { data: OwnerSellerInspection; children: ReactNode }) {
  return <Inspection.Provider value={data}>{children}</Inspection.Provider>;
}
/** No capability or seller identity is supplied by the browser. This context only suppresses actions. */
export function refuseSellerInspectionWrite(preview: unknown) {
  if (preview) throw new Error("Owner Preview Mode is read-only. Use separately authorized test controls instead.");
}
