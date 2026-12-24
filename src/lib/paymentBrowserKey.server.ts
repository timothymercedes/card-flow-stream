import { isOwnLivePublishableKey, isOwnTestPublishableKey, LIVE_ONLY_MESSAGE, TEST_NOT_ON_LIVE_SITE_MESSAGE } from "./paymentMode";
import { currentPaymentMode, onLiveSite } from "./paymentClients.server";

export const TEST_BROWSER_KEY_SETTING = "STRIPE_TEST_PUBLISHABLE_KEY";
export const TEST_BROWSER_KEY_MISSING = "Test payments are not fully set up: the test browser key for the payment account is missing. No payment was started.";

/** The browser key always matches the account the server will use; a key from another account or mode is refused. */
export function browserKey(environment: "sandbox" | "live"): { publishableKey: string } | { error: string } {
  if (environment === "live") {
    if (currentPaymentMode() !== "live") return { error: LIVE_ONLY_MESSAGE };
    const key = process.env["STRIPE_PUBLISHABLE_KEY"];
    return isOwnLivePublishableKey(key) ? { publishableKey: key } : { error: "Payments are not set up. No payment was started." };
  }
  // The published site never hands a test key to a browser.
  if (onLiveSite()) return { error: TEST_NOT_ON_LIVE_SITE_MESSAGE };
  const key = process.env[TEST_BROWSER_KEY_SETTING];
  return isOwnTestPublishableKey(key) ? { publishableKey: key } : { error: TEST_BROWSER_KEY_MISSING };
}
