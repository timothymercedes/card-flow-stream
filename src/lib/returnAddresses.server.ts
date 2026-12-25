// Server-only: reads the seller's return address for a label and keeps the permanent address record.
import { addressSnapshot, pickReturnAddress, type ReturnAddress, type SavedReturnAddressRow } from "./returnAddresses";

type Db = any;
const COLS = "id,label,name,street1,street2,city,state,zip,country,phone,is_default,validated_at,archived_at";
const PROFILE = "full_name,address_line1,address_city,address_state,address_zip,address_country,phone";
/** The two tables arrive with an Owner-approved database change; until then the profile address is the only one. */
const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42501" || /does not exist|schema cache/i.test(e.message ?? ""));

export async function readSavedReturnAddresses(db: Db, userId: string): Promise<{ installed: boolean; rows: SavedReturnAddressRow[] }> {
  const { data, error } = await db.from("seller_return_addresses").select(COLS).eq("user_id", userId).is("archived_at", null).order("is_default", { ascending: false }).order("created_at", { ascending: true }).limit(50);
  if (error) { if (missing(error)) return { installed: false, rows: [] }; throw new Error("Your return addresses could not be loaded. Nothing was bought."); }
  return { installed: true, rows: (data ?? []) as SavedReturnAddressRow[] };
}

/** The FROM / return address for a label. Throws with a sentence the seller can act on; never falls back to a company address. */
export async function resolveReturnAddress(db: Db, userId: string, selectedId?: string | null): Promise<ReturnAddress> {
  const [{ rows }, { data: profile }] = await Promise.all([readSavedReturnAddresses(db, userId), db.from("profiles").select(PROFILE).eq("id", userId).maybeSingle()]);
  const { address, problem } = pickReturnAddress(rows, profile, selectedId);
  if (!address || problem) throw new Error(problem ?? "Add a return address before generating a label.");
  // A saved address without its own phone uses the account phone: carriers require one on the label.
  return address.phone ? address : { ...address, phone: (profile as { phone?: string | null } | null)?.phone ?? null };
}

/**
 * Keeps the FROM and TO address exactly as used for a generated label. Called once after postage is bought; a failure
 * is logged and never undoes the label. The record cannot be edited later, so profile changes never reach it.
 */
export async function recordShipmentAddresses(db: Db, input: { orderId?: string; tradeId?: string; tradeSide?: "from" | "to"; senderId: string; returnAddress: ReturnAddress | null; kind: "package" | "envelope" | "trade"; provider: string; shipmentId?: string | null; from?: unknown; to?: unknown }): Promise<boolean> {
  try {
    // What the carrier printed when it answers in full; otherwise exactly what was sent to it.
    let from = addressSnapshot(input.from as never);
    if (!from["street1"]) from = addressSnapshot(input.returnAddress);
    let to = addressSnapshot(input.to as never);
    if (!to["street1"] && input.orderId) {
      const { data: o } = await db.from("orders").select("ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country").eq("id", input.orderId).maybeSingle();
      to = addressSnapshot({ name: o?.ship_name, street1: o?.ship_address, city: o?.ship_city, state: o?.ship_state, zip: o?.ship_zip, country: o?.ship_country || "US" });
    }
    if (!from["street1"] || !to["street1"]) { console.error("shipment address record skipped: incomplete address", input.orderId ?? input.tradeId); return false; }
    const { error } = await db.from("shipment_address_records").insert({
      order_id: input.orderId ?? null, trade_id: input.tradeId ?? null, trade_side: input.tradeSide ?? null, sender_id: input.senderId,
      return_address_id: input.returnAddress?.id ?? null, kind: input.kind, provider: input.provider, provider_shipment_id: input.shipmentId ?? null, from_address: from, to_address: to,
    });
    if (error) { if (!missing(error)) console.error("shipment address record failed", input.orderId ?? input.tradeId, error.message); return false; }
    return true;
  } catch (e) { console.error("shipment address record failed", e instanceof Error ? e.message : e); return false; }
}

/** The same permanent record for one side of a PB Trade: the sender's return address and the partner's delivery address. */
export async function recordTradeShipmentAddresses(db: Db, input: { tradeId: string; side: "from" | "to"; senderId: string; provider: string; shipmentId?: string | null; easyPostShipmentId?: string | null }): Promise<boolean> {
  try {
    let from: unknown; let to: unknown;
    const returnAddress = await resolveReturnAddress(db, input.senderId).catch(() => null);
    if (input.easyPostShipmentId) {
      const { getShipment } = await import("./easypost.server");
      const printed = await getShipment(input.easyPostShipmentId).catch(() => null);
      if (printed?.ok && printed.body) { from = printed.body.from_address; to = printed.body.to_address; }
    }
    if (!to) {
      const { data: trade } = await db.from("trades").select("from_user_id,to_user_id").eq("id", input.tradeId).maybeSingle();
      const partner = trade ? (trade.from_user_id === input.senderId ? trade.to_user_id : trade.from_user_id) : null;
      const { data: p } = partner ? await db.from("profiles").select(PROFILE).eq("id", partner).maybeSingle() : { data: null };
      to = { name: p?.full_name || "Trader", street1: p?.address_line1, city: p?.address_city, state: p?.address_state, zip: p?.address_zip, country: p?.address_country || "US" };
    }
    return await recordShipmentAddresses(db, { tradeId: input.tradeId, tradeSide: input.side, senderId: input.senderId, returnAddress, kind: "trade", provider: input.provider, shipmentId: input.shipmentId ?? null, from, to });
  } catch (e) { console.error("trade shipment address record failed", e instanceof Error ? e.message : e); return false; }
}
