/**
 * PB Store product changes. The listing update runs as the signed-in staff member, so the
 * database's own PB Store rules (staff-only trigger, row policies) still decide; the history
 * record is written first by the server, so a change can never exist without its record.
 */
import { PB_STORE_AUDIT_ACTION, pbStorePatch, type ManagedPbStoreProduct, type PbStoreChange } from "./pbStore";

const COLS = "id,seller_id,channel,title,description,category,condition,price,buy_now_price,quantity,sold_count,shipping_price,visibility,closed_at,image_url,back_image_url,product_details";
type Clients = { db: any; admin: any; userId: string };

function photosOf(row: any): string[] {
  const p = row?.product_details?.photos;
  const list = Array.isArray(p) ? p.filter((x: unknown): x is string => typeof x === "string") : [];
  return list.length ? list : [row?.image_url, row?.back_image_url].filter((x: unknown): x is string => typeof x === "string" && !!x);
}

export function toManagedProduct(row: any, userId: string): ManagedPbStoreProduct {
  return {
    id: row.id, title: row.title ?? "", description: row.description ?? "", category: row.category ?? "other_tcg", condition: row.condition ?? "NM",
    price: Number(row.buy_now_price ?? row.price ?? 0), quantity: Number(row.quantity ?? 1), soldCount: Number(row.sold_count ?? 0),
    shippingPrice: Number(row.shipping_price ?? 0), photos: photosOf(row),
    archived: row.visibility !== "public", closed: !!row.closed_at, canEdit: row.seller_id === userId,
  };
}

export async function listManagedProducts(c: Clients): Promise<ManagedPbStoreProduct[]> {
  const { data, error } = await c.db.from("listings").select(COLS).eq("channel", "pb_store").eq("is_demo", false).order("created_at", { ascending: false }).limit(200);
  if (error) { console.error("pb store manage list failed", error); throw new Error("Products couldn't be loaded. Please try again."); }
  return (data ?? []).map((row: any) => toManagedProduct(row, c.userId));
}

export async function applyPbStoreChange(c: Clients, id: string, change: PbStoreChange, now = new Date()): Promise<{ id: string }> {
  const { data: before, error } = await c.db.from("listings").select(COLS).eq("id", id).maybeSingle();
  if (error || !before) throw new Error("That PB Store product wasn't found.");
  const patch = pbStorePatch(before, change, c.userId, now);
  const { id: _id, ...beforeState } = before;
  const entry = {
    admin_id: c.userId, action: PB_STORE_AUDIT_ACTION[change.kind], target_table: "listings", target_id: id,
    subject_user_id: before.seller_id, before_state: beforeState, after_state: { ...beforeState, ...patch },
  };
  const { error: logErr } = await c.admin.from("admin_action_log").insert(entry);
  if (logErr) { console.error("pb store history write failed", logErr); throw new Error("Nothing was changed, because the change history couldn't be recorded. Please try again."); }
  const { data: saved, error: upErr } = await c.db.from("listings").update(patch).eq("id", id).eq("channel", "pb_store").eq("seller_id", c.userId).select("id").maybeSingle();
  if (upErr || !saved) {
    console.error("pb store update failed", upErr);
    await c.admin.from("admin_action_log").insert({ ...entry, action: `${entry.action}_failed`, after_state: beforeState, reason: "The change was not applied." });
    throw new Error("The product couldn't be updated. Nothing was changed.");
  }
  return { id };
}
