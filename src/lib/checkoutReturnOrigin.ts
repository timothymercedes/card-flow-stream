import { teamTestOrigin } from "./teamTestEnvironment";

const productionOrigins = new Set(["https://pullbidlive.com", "https://www.pullbidlive.com", "https://card-flow-stream.lovable.app"]);
/**
 * This project's own preview addresses, written out in full (never a pattern): the local server, the shared preview,
 * the outside-caller host and the address the Lovable editor shows the preview on. Test-mode returns only.
 */
const PROJECT_PREVIEW_ORIGINS: ReadonlySet<string> = new Set([
  "http://localhost:8080",
  "https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app",
  "https://project--c81c8301-d89c-4830-8ab7-06f678968bc1-dev.lovable.app",
  "https://c81c8301-d89c-4830-8ab7-06f678968bc1.lovableproject.com",
]);
/** A separate team test copy returns shoppers to itself, never to the published site (server setting, test backends only). */
const copyOrigin = (): string | null => teamTestOrigin(typeof process === "undefined" ? {} : process.env, productionOrigins);

/** The configuration is server-controlled; never accept Host, Origin or forwarded headers. */
export function trustedCheckoutOrigin(configured: string | undefined): string {
  const copy = copyOrigin();
  if (copy) return copy;
  if (!configured) return "https://pullbidlive.com";
  try {
    const url = new URL(configured);
    if (url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash ||
      !productionOrigins.has(url.origin)) throw new Error();
    return url.origin;
  } catch { throw new Error("Checkout destination is unavailable."); }
}

export function bazaarCheckoutReturnUrl(origin: string, orderId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) throw new Error("Checkout destination is unavailable.");
  return `${trustedCheckoutOrigin(origin)}/bazaar/orders/${orderId}?session_id={CHECKOUT_SESSION_ID}`;
}

/** Approved destinations only. Checkout never accepts redirect parameters or alternate paths. */
export function validatePaymentReturnUrl(raw: string, configured: string | undefined, checkout = true, previewAllowed = checkout): string {
  try {
    const url = new URL(raw);
    const origin = trustedCheckoutOrigin(configured);
    const copy = copyOrigin();
    // Localhost and this project's preview are permitted only for sandbox confirmation.
    const preview = PROJECT_PREVIEW_ORIGINS.has(url.origin) || url.origin === copy
      || (!!copy && url.origin === copy.replace("id-preview--", "project--").replace(".lovable.app", "-dev.lovable.app"));
    if (url.username || url.password || url.hash || (!productionOrigins.has(url.origin) && !(previewAllowed && preview))) throw new Error();
    if (checkout) {
      if (url.pathname !== "/checkout/return") throw new Error();
      for (const key of url.searchParams.keys()) if (!["test", "session_id"].includes(key)) throw new Error();
      if (url.searchParams.getAll("test").length > 1 || url.searchParams.getAll("session_id").length > 1) throw new Error();
      const test = url.searchParams.get("test");
      if (test !== null && !["true", "false"].includes(test)) throw new Error();
      if ((preview || copy) && test !== "true") throw new Error();
      const session = url.searchParams.get("session_id");
      if (session !== null && session !== "{CHECKOUT_SESSION_ID}" && !/^cs_[a-zA-Z0-9_]+$/.test(session)) throw new Error();
    } else {
      // Every page that can show the seller verification step may be the page Stripe returns to.
      if (!/^\/(?:payouts|sell(?:\/bulk)?|seller(?:\/[^/]+)?|hub|store|listings\/new|vault)$/.test(url.pathname)) throw new Error();
      for (const [key, value] of url.searchParams) {
        if (!((key === "from" && value === "stripe") || (key === "connect" && ["return", "refresh"].includes(value)))) throw new Error();
      }
    }
    // Preserve approved sandbox previews for the existing test confirmation workflow.
    return `${copy ?? (preview ? url.origin : origin)}${url.pathname}${url.search}`.replace(/%7BCHECKOUT_SESSION_ID%7D/gi, "{CHECKOUT_SESSION_ID}");
  } catch { throw new Error("Invalid payment return address."); }
}