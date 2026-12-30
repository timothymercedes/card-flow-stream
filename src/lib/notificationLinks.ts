/**
 * Where a transaction notice opens (pure). Notices are written with a page address only; this sends an
 * offer or order notice to the section of that page that holds the transaction, instead of the top of
 * a general page. Addresses it does not know are returned unchanged.
 */
export type NoticeTarget = { to: string; hash?: string };

export function noticeTarget(type: string, link: string | null): NoticeTarget | null {
  if (!link) return null;
  const [path = "", hash] = link.split("#");
  // Older shipping reminders were saved pointing at "/seller", a page that never existed; they open the seller's orders.
  if (path === "/seller") return { to: "/store/manage/orders" };
  if (hash) return { to: path, hash };
  if (type === "offer") {
    if (/^\/market\/[0-9a-f-]{36}$/i.test(path)) return { to: path, hash: "offer" }; // the offer itself on its listing
    if (path === "/store") return { to: "/store", hash: "offers" };          // seller: Offers & Sales
    if (path === "/orders") return { to: "/offers", hash: "offers-sent" };    // buyer: My Offers
    if (path === "/vault") return { to: "/offers", hash: "offers-received" }; // Vault owner: offers received
  }
  if (type === "order" && path === "/store") return { to: "/store", hash: "orders" };
  return { to: path };
}
