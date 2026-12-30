/** Server-only EasyPost return label. No Shippo fallback, no browser-chosen price, no invented package size. */
import { createShipment } from "./easypost.server";
import { stateCode } from "./tax/taxAddress";
import { purchaseEasyPost, refundEasyPost } from "./shippingProviders.server";
import { resolveReturnAddress, recordShipmentAddresses } from "./returnAddresses.server";

type Db = any;
const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);

export type ReturnLabelResult = { ok: true; labelUrl: string; test: boolean } | { ok: false; error: string };

/** Buys one label for an approved return. A claimed purchase is never retried while its outcome is unknown. */
export async function ensureOrderReturnLabel(db: Db, returnId: string): Promise<ReturnLabelResult> {
  const { data: existing, error: readError } = await db.from("order_returns").select("id,order_id,status,label_url,label_shipment_id,label_purchase_started_at").eq("id", returnId).maybeSingle();
  if (readError) return { ok: false, error: missing(readError) ? "Returns are not switched on yet." : "The return could not be read. Nothing was bought." };
  if (!existing) return { ok: false, error: "Return not found." };
  if (existing.label_url && ["label_ready", "in_transit", "delivered", "refund_pending", "refunded"].includes(existing.status)) return { ok: true, labelUrl: existing.label_url, test: false };
  if (existing.status !== "approved") return { ok: false, error: "This return is not ready for a label." };
  if (existing.label_purchase_started_at) return { ok: false, error: "A return-label purchase is already being checked. Do not buy another label yet." };

  const { data: claimed, error: claimError } = await db.rpc("claim_order_return_label", { _id: returnId });
  if (claimError) return { ok: false, error: missing(claimError) ? "Returns are not switched on yet." : "The return-label purchase could not be locked. Nothing was bought." };
  if (!claimed) return { ok: false, error: "A return-label purchase is already in progress. Do not buy another label." };
  const release = async () => { await db.rpc("release_order_return_label_claim", { _id: returnId }); };

  const { data: order, error: orderError } = await db.from("orders").select("id,buyer_id,seller_id,title,order_number,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country,parcel_weight_oz,parcel_dims").eq("id", existing.order_id).maybeSingle();
  if (orderError || !order) { await release(); return { ok: false, error: "The original order could not be read. Nothing was bought." }; }
  const dims = order.parcel_dims as { lengthIn?: unknown; widthIn?: unknown; heightIn?: unknown } | null;
  const parcel = { weightOz: Number(order.parcel_weight_oz), lengthIn: Number(dims?.lengthIn), widthIn: Number(dims?.widthIn), heightIn: Number(dims?.heightIn) };
  if (![parcel.weightOz, parcel.lengthIn, parcel.widthIn, parcel.heightIn].every((n) => Number.isFinite(n) && n > 0)) {
    await release();
    return { ok: false, error: "The original package size is missing. Staff must confirm the return package before a label can be bought." };
  }
  if (!order.ship_name || !order.ship_address || !order.ship_city || !order.ship_state || !order.ship_zip) {
    await release();
    return { ok: false, error: "The buyer's original delivery address is incomplete. Nothing was bought." };
  }
  let sellerAddress;
  try { sellerAddress = await resolveReturnAddress(db, order.seller_id); }
  catch (e) { await release(); return { ok: false, error: `${e instanceof Error ? e.message : "The seller's return address is missing."} Nothing was bought.` }; }

  const from = { name: order.ship_name, street1: order.ship_address, city: order.ship_city, state: stateCode(order.ship_state) ?? order.ship_state, zip: order.ship_zip, country: order.ship_country || "US" };
  const to = { name: sellerAddress.name, street1: sellerAddress.street1, ...(sellerAddress.street2 ? { street2: sellerAddress.street2 } : {}), city: sellerAddress.city, state: sellerAddress.state, zip: sellerAddress.zip, country: sellerAddress.country || "US", ...(sellerAddress.phone ? { phone: sellerAddress.phone } : {}) };
  const created = await createShipment({ from, to, parcel, reference: `return:${returnId}`, verifyDelivery: true });
  if (!created.ok || !created.body) { await release(); return { ok: false, error: `EasyPost could not price this return: ${created.error ?? "no answer"}. Nothing was bought.` }; }
  if (created.body.to_address?.verifications?.delivery?.success === false) { await release(); return { ok: false, error: "The seller's return address could not be verified. Nothing was bought." }; }
  const rate = (created.body.rates ?? []).filter((r) => Number(r.rate) > 0).sort((a, b) => Number(a.rate) - Number(b.rate))[0];
  if (!rate) { await release(); return { ok: false, error: "EasyPost offered no return postage for this package. Nothing was bought." }; }

  const tx = await purchaseEasyPost(db, order.id, { shipmentId: created.body.id, rateId: rate.id }, 0, { provider: rate.carrier, servicelevel: { name: rate.service } });
  if (!tx) return { ok: false, error: "EasyPost did not confirm the return-label outcome. Do not retry until this purchase is checked." };
  if (tx.status !== "SUCCESS" || !tx.label_url || !tx.tracking_number) { await release(); return { ok: false, error: `${(tx.messages ?? []).map((m: any) => m.text).join("; ") || "EasyPost did not return a return label"}. Nothing was bought.` }; }
  const postageCents = cents(tx.rate?.amount);
  const saved = await db.rpc("record_order_return_label", { _id: returnId, _shipment: tx.object_id, _tracking: tx.tracking_number, _url: tx.label_url, _carrier: tx.rate?.provider ?? rate.carrier, _postage_cents: postageCents });
  if (saved.error) {
    // A bought label must not be duplicated. Ask EasyPost to void it and leave the record for reconciliation.
    const refunded = await refundEasyPost(created.body.id).catch(() => null);
    return { ok: false, error: `The return label was bought but could not be saved${refunded?.status === "SUCCESS" ? "; EasyPost confirmed its refund" : "; its refund needs staff review"}. Do not buy another label.` };
  }
  await recordShipmentAddresses(db, { orderId: order.id, senderId: order.buyer_id, returnAddress: sellerAddress, kind: "package", provider: "easypost", shipmentId: created.body.id, from: created.body.from_address ?? from, to: created.body.to_address ?? to });
  return { ok: true, labelUrl: tx.label_url, test: created.body.mode === "test" };
}
