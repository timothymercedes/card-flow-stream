/**
 * Rules for the event emails (Owner request, Dec 15 2026): which template an event uses, which notification
 * switch the member controls it with, and the key that keeps a retried event from sending twice.
 * Pure and shared by the server sender, the templates and the tests.
 */
export type EventEmailKind =
  | "seller_approved" | "tracking_update" | "delivered" | "pickup" | "refund_dispute" | "security_alert" | "support_ticket" | "rewards";

type Category = "cat_orders" | "cat_seller" | "cat_system";
type Config = {
  template: string; displayName: string; eyebrow: string; headline: string; detail: string; button: string; path: string; footer: string;
  /** The member's notification category switch; null = account safety, always sent. */
  category: Category | null; previewReference?: string;
};

const PREFS = "You get this email because email alerts are on for your account. Change them any time at {site}/settings under Notifications.";
const SAFETY = "This is an account safety notice, so it is sent even when other email alerts are off. If this wasn't you, change your password right away and contact us at {site}/support.";

export const EVENT_EMAILS: Record<EventEmailKind, Config> = {
  seller_approved: { template: "seller-approved", displayName: "Seller application approved", eyebrow: "SELLER", category: "cat_seller", path: "/store",
    headline: "Your seller application is approved", detail: "Welcome aboard. Open your Seller Hub to finish your store, set up payouts and create your first listing. Selling rules, payout holds and safety reviews apply as described in the Seller Agreement.", button: "Open Seller Hub", footer: PREFS },
  tracking_update: { template: "tracking-update", displayName: "Shipping and tracking update", eyebrow: "SHIPPING", category: "cat_orders", path: "/orders",
    headline: "Your order is on its way", detail: "The carrier has scanned your package. Open your order to follow it.", button: "Track my order", footer: PREFS, previewReference: "PB-001234" },
  delivered: { template: "order-delivered", displayName: "Order delivered", eyebrow: "DELIVERED", category: "cat_orders", path: "/orders",
    headline: "Your order was delivered", detail: "The carrier reports your package as delivered. Open your order if anything is missing or not as described.", button: "View my order", footer: PREFS, previewReference: "PB-001234" },
  pickup: { template: "pickup-update", displayName: "Local Pickup update", eyebrow: "LOCAL PICKUP", category: "cat_orders", path: "/pickup",
    headline: "Your Local Pickup appointment is confirmed", detail: "Open Local Pickup for the time and the safety steps. The meeting place and your private codes are shown only inside PullBid Live, never by email.", button: "Open Local Pickup", footer: PREFS },
  refund_dispute: { template: "refund-dispute", displayName: "Refund or dispute update", eyebrow: "REFUNDS & DISPUTES", category: "cat_orders", path: "/orders",
    headline: "There is an update on your refund or dispute", detail: "Open your order to see the decision and any amount returned. Refunds reach your original payment method on your bank's schedule.", button: "View my order", footer: PREFS, previewReference: "PB-001234" },
  security_alert: { template: "security-alert", displayName: "Security alert", eyebrow: "ACCOUNT SAFETY", category: null, path: "/settings?section=sessions",
    headline: "A change was made to your account", detail: "We are letting you know so you can act quickly if it wasn't you.", button: "Review my account", footer: SAFETY },
  support_ticket: { template: "support-ticket", displayName: "Support ticket update", eyebrow: "SUPPORT", category: "cat_system", path: "/support",
    headline: "We received your support request", detail: "Our team will reply inside PullBid Live. Open Support to add details or read the answer.", button: "Open Support", footer: PREFS, previewReference: "Ticket 4F2A9C1B" },
  rewards: { template: "rewards", displayName: "Reward unlocked", eyebrow: "REWARDS", category: "cat_system", path: "/rewards",
    headline: "You unlocked a reward", detail: "Open Rewards to see what you earned and what you can unlock next. Rewards follow the eligibility rules shown on that page.", button: "Open Rewards", footer: PREFS },
};

type Prefs = { email_enabled?: boolean | null } & Partial<Record<Category, boolean | null>>;

/** Account safety notices always go out; every other kind needs the member's email switch and its category left on. */
export function eventEmailAllowed(kind: EventEmailKind, prefs: Prefs | null | undefined): boolean {
  const category = EVENT_EMAILS[kind].category;
  if (category === null) return true;
  return prefs?.email_enabled === true && prefs[category] !== false;
}

/** One email per member, kind and event: a retry or a second path for the same event reuses the key. */
export function eventEmailKey(kind: EventEmailKind, eventId: string, userId: string): string {
  return `event-${kind}-${eventId}-${userId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 200);
}
