import type Stripe from "stripe";

/** Card wallets are provided by Stripe when eligible; Link is separately disabled. */
export function marketplaceCheckoutOptions() {
  return {
    payment_method_types: ["card"],
    wallet_options: { link: { display: "never" } },
    saved_payment_method_options: {
      payment_method_save: "enabled",
      // Only cards the buyer consented to redisplay; never broaden legacy auction consent.
      allow_redisplay_filters: ["always"],
    },
    branding_settings: {
      display_name: "PullBid Live",
      background_color: "#171613",
      button_color: "#d4af37",
      border_style: "rounded",
    },
  } satisfies Pick<Stripe.Checkout.SessionCreateParams,
    "payment_method_types" | "wallet_options" | "saved_payment_method_options" | "branding_settings">;
}