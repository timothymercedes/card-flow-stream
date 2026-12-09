// Shared presentation rules for the bell and the full Notification Center.
// Delivery consent and security enforcement stay in the existing notification system.
export type Notice = {
  id: string;
  type: string;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
};

export type NoticeCategory = "social" | "orders" | "live" | "offers" | "trades" | "account" | "vault";
export type NoticeTab = "all" | "unread" | NoticeCategory;

export const NOTICE_TABS: readonly { key: NoticeTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "social", label: "Social" },
  { key: "orders", label: "Orders" },
  { key: "live", label: "Live" },
  { key: "offers", label: "Offers" },
  { key: "trades", label: "Trades" },
  { key: "vault", label: "Vault" },
  { key: "account", label: "Account" },
];

const SOCIAL = new Set([
  "follow", "new_follower", "like", "reaction", "comment", "comment_reply", "mention", "reply",
  "dm", "message", "share", "post", "shoutout",
]);
const ORDERS = new Set([
  "order", "sale", "payment", "payment_failed", "payment_pending", "payment_refunded", "refund",
  "shipping", "shipped", "delivered", "listing_sold", "bazaar_order", "order_label_created",
  "order_auto_cancelled", "package_lost", "late_shipment", "missed_shipping_deadline_auto_cancel",
  "shipping_shortfall", "label_never_scanned", "reissue_label", "giveaway_host_charge_failed",
  "order_packed", "order_ready_for_dropoff", "order_shipped", "order_delivered", "order_cancelled",
]);
const LIVE = new Set([
  "live", "live_started", "share_live", "collab_invite", "collab_join", "collab_request",
  "collab_accepted", "collab_response", "tip", "stream_tip", "stream_promotion", "giveaway",
  "giveaway_win", "winning", "prebid", "live_inactivity", "ko_request", "ko_accepted",
  "seller_live",
]);
const OFFERS = new Set(["offer", "unpaid_offer", "bid", "outbid", "auction", "auction_ending", "won"]);
const ACCOUNT = new Set([
  "security", "verification", "seller_agreement", "seller_agreement_reaccept", "dispute", "dispute_update",
  "system", "announcement", "warning", "support", "timesheet", "appeal_decision", "listing_review",
  "suspicious_seller_late_rate", "admin_warning_issued",
]);
const ESSENTIAL = new Set([
  ...ORDERS, ...OFFERS, "security", "verification", "seller_agreement", "seller_agreement_reaccept",
  "dispute", "dispute_update", "warning", "support", "appeal_decision", "giveaway", "giveaway_win", "winning",
]);
const GROUPABLE = new Set(["like", "reaction", "comment", "comment_reply", "reply", "share_live", "tip", "shoutout"]);

export function isNoticeTab(value: unknown): value is NoticeTab {
  return typeof value === "string" && NOTICE_TABS.some((tab) => tab.key === value);
}

export function noticeCategory(notice: Pick<Notice, "type" | "body" | "link">): NoticeCategory {
  const type = notice.type.toLowerCase();
  const link = notice.link?.toLowerCase() ?? "";
  const body = notice.body.toLowerCase();
  if (type.includes("vault") || link.startsWith("/vault") || body.includes("vault")) return "vault";
  if (type.includes("trade") || link.startsWith("/trades")) return "trades";
  if (OFFERS.has(type)) return "offers";
  if (ORDERS.has(type)) return "orders";
  if (LIVE.has(type)) return "live";
  if (SOCIAL.has(type)) return "social";
  return ACCOUNT.has(type) ? "account" : "account";
}

/** Only read, nonessential Social/Live notices are offered for clearing in the interface. */
export function noticeClearable(notice: Notice): boolean {
  const category = noticeCategory(notice);
  return notice.read && (category === "social" || category === "live") && !ESSENTIAL.has(notice.type.toLowerCase());
}

export function filterNotices(items: Notice[], tab: NoticeTab): Notice[] {
  if (tab === "all") return items;
  if (tab === "unread") return items.filter((item) => !item.read);
  return items.filter((item) => noticeCategory(item) === tab);
}

export type NoticeGroup = {
  key: string;
  latest: Notice;
  entries: Notice[];
  unreadIds: string[];
};

/** Repetitive reactions to the same target on one UTC day collapse; unrelated notices never merge. */
export function groupNotices(items: Notice[]): NoticeGroup[] {
  const groups = new Map<string, NoticeGroup>();
  for (const item of items) {
    const canGroup = GROUPABLE.has(item.type.toLowerCase()) && !!item.link;
    const key = canGroup
      ? `${item.type}:${item.link}:${item.created_at.slice(0, 10)}`
      : `single:${item.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.entries.push(item);
      if (!item.read) existing.unreadIds.push(item.id);
    } else {
      groups.set(key, {
        key,
        latest: item,
        entries: [item],
        unreadIds: item.read ? [] : [item.id],
      });
    }
  }
  return [...groups.values()];
}
