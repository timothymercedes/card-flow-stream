import { createServerFn } from "@tanstack/react-start";
import { queryOptions } from "@tanstack/react-query";
import type { PromoAnnouncementState } from "./promoAnnouncement";

/**
 * Whether the seller launch promotion and real seller sales are both switched on. Public on purpose:
 * it answers two yes/no facts every visitor may know and reads no account, order or enrollment.
 */
export const getPromoAnnouncementState = createServerFn({ method: "GET" }).handler(async (): Promise<PromoAnnouncementState> => {
  const { liveSellerSalesOpen } = await import("./paymentConfirmation");
  return {
    promoReleased: process.env["INTRO_PROMO_RELEASED"] === "true",
    sellerSalesOpen: liveSellerSalesOpen(process.env["LIVE_SELLER_SALES_RELEASED"]),
  };
});

export const promoAnnouncementQuery = queryOptions({
  queryKey: ["promo-announcement-state"],
  queryFn: () => getPromoAnnouncementState(),
  staleTime: 5 * 60_000,
});
