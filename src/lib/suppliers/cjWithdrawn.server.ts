/**
 * Taking a product off sale after CJ's definite answer that it no longer sells it (server only).
 * Shared by the catalog scan and by checkout so both retire it the same way, once: every open option is
 * rejected, switched off and set to zero stock, one history line is written, and a published product is
 * paused. Nothing is deleted. Never call this for a refused or unanswered CJ call (see isCjRefusedCall).
 */
type Client = { from(table: string): any };
export type WithdrawnLink = { id: string; variant_id: string | null };

export async function retireWithdrawnCjLinks(db: Client, p: { supplierId: string; productId: string; productStatus: string; links: WithdrawnLink[]; nowIso: string; foundBy: "scan" | "checkout" }): Promise<number> {
  const first = p.links[0];
  if (!first) return 0;
  const ids = p.links.map((l) => l.id), vids = p.links.flatMap((l) => (l.variant_id ? [l.variant_id] : []));
  await db.from("bazaar_supplier_product_links").update({ review_status: "rejected", sync_status: "discontinued", supplier_stock: 0, last_synced_at: p.nowIso }).in("id", ids);
  if (vids.length) await db.from("bazaar_product_variants").update({ is_active: false, quantity: 0 }).in("id", vids);
  await db.from("bazaar_supplier_events").insert({ supplier_id: p.supplierId, link_id: first.id, event_type: "qualify_failed", details: { reason: "discontinued", options: ids.length, found_by: p.foundBy } });
  if (p.productStatus === "published") await db.from("bazaar_products").update({ status: "paused" }).eq("id", p.productId).eq("status", "published");
  return ids.length;
}

/** Checkout found the product withdrawn: retire every open option that points at the same CJ product. */
export async function retireWithdrawnCjProduct(db: Client, p: { supplierId: string; productId: string; itemRef: string; nowIso: string }): Promise<number> {
  const { data: product } = await db.from("bazaar_products").select("id,status").eq("id", p.productId).maybeSingle();
  if (!product) return 0;
  const { data: links } = await db.from("bazaar_supplier_product_links").select("id,variant_id,review_status").eq("product_id", p.productId).eq("supplier_id", p.supplierId).eq("supplier_item_ref", p.itemRef);
  const open = ((links ?? []) as (WithdrawnLink & { review_status: string })[]).filter((l) => l.review_status !== "rejected");
  return retireWithdrawnCjLinks(db, { supplierId: p.supplierId, productId: p.productId, productStatus: product.status, links: open, nowIso: p.nowIso, foundBy: "checkout" });
}
