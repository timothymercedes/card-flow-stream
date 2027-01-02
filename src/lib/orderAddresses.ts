// Buyer address privacy on order screens.
// Member screens never read the name, street, city or postal code from orders directly: they list
// ORDER_MEMBER_COLUMNS and get those four fields through attachOrderAddresses, which asks the database
// lookup that decides per order who may see them (buyer, owner/administrators, or the seller of a paid,
// open order). State and country stay ordinary order columns for tax and packing.

export const ORDER_ADDRESS_FIELDS = ["ship_name", "ship_address", "ship_city", "ship_zip"] as const;

/**
 * Columns only the server reads: the label-purchase lock, why an order closed without a sale, when a charge was
 * last started, the delivery-address counter, and what a label cost and the shipping margin (owner accounting only:
 * never a buyer's or a seller's figure). Members hold no read permission on them, so listing one refuses the whole order read.
 */
export const ORDER_SERVER_ONLY_FIELDS = ["label_purchase_started_at", "cancel_reason", "payment_attempt_at", "ship_address_revision", "label_cost_cents", "shipping_margin_cents"] as const;

export type OrderAddress = { [K in (typeof ORDER_ADDRESS_FIELDS)[number]]: string | null };

/** Every orders column a member screen may select. Kept in step with the table by orderAddresses.test.ts. */
export const ORDER_MEMBER_COLUMNS: string = [
  "id, listing_id, buyer_id, seller_id, title, amount, company_retail",
  "ship_state, ship_country, status, tracking_number, carrier, created_at",
  "shipped_at, delivered_at, item_image_url, stream_id, description, commission_rate",
  "condition, order_group_id, payment_status, tracking_url, paid_at, seller_stripe_account_id",
  "commission_amount, seller_payout_amount, quantity, payment_failure_count, payment_failed_at, payment_retry_deadline",
  "stripe_payment_intent_id, stripe_charge_id, refunded_amount, refunded_at, idempotency_key, auction_number",
  "shipment_verified_at, shipment_verification_code, shipping_due_at, is_late_shipment, last_ship_reminder_at, ship_reminder_count",
  "payout_held, label_url, is_giveaway, prep_status, packed_at, ready_at",
  "dropoff_scanned_at, shipping_amount, fee_index, fee_absorbed_by, platform_fee_cents, processing_fee_cents",
  "buyer_processing_fee_cents, seller_processing_fee_cents, fee_split_mode, tax_cents, taxable_subtotal_cents, tax_rate_bps",
  "tax_jurisdiction, tax_provider, tax_country, tax_state, final_charged_total_cents, refunded_tax_cents",
  "tax_reconciliation_status, tax_reconciliation_details, order_number, shipping_status",
  "label_purchased_at, first_scan_at, payout_eligible_at, lost_marked_at, payout_paid_at, payout_paid_amount_cents",
  "insurance_status, insurance_provider, insurance_coverage_cents, insurance_fee_cents, insurance_paid_by, insurance_purchased_at",
  "insurance_provider_ref, insurance_added_post_purchase, carrier_delivered_at, payout_hold_reason, label_transaction_id, label_refund_status",
  "label_refund_requested_at, parcel_weight_oz, parcel_dims, signature_required, signature_waived, shipment_insured_cents",
  "ship_address_validated_at, delivery_choice, envelope_mailed_at, buyer_received_at, shipping_settings_snapshot, auction_round, vault_offer_id",
].join(", ").replace(/\s+/g, "");

/**
 * Order figures that belong to the seller and the company, never to the buyer: commission, the seller's payout and
 * its holds, the seller's share of card processing, the seller's payout account, the label file and its purchase
 * reference, and the seller's saved shipping settings. Buyer screens must not list them (ORDER_BUYER_COLUMNS).
 * Stage 2 of release-candidates/order-postage-privacy closes them in the database as well.
 */
export const ORDER_SELLER_PRIVATE_FIELDS = [
  "commission_rate", "commission_amount", "seller_payout_amount", "seller_processing_fee_cents", "fee_absorbed_by",
  "seller_stripe_account_id", "payout_held", "payout_hold_reason", "payout_eligible_at", "payout_paid_at", "payout_paid_amount_cents",
  "label_url", "label_transaction_id", "label_refund_status", "label_refund_requested_at", "shipping_settings_snapshot",
] as const;

/** Every orders column a buyer screen may select: the member list without the seller's and the company's figures. */
export const ORDER_BUYER_COLUMNS: string = ORDER_MEMBER_COLUMNS.split(",")
  .filter((c) => !(ORDER_SELLER_PRIVATE_FIELDS as readonly string[]).includes(c)).join(",");

type OrderState = { status?: string | null; payment_status?: string | null };

const SELLER_OPEN_PAYMENT_STATES = new Set(["paid", "partial_refund", "disputed", "chargeback", "chargeback_lost"]);

/** The seller needs the address only for an order that was paid and is neither cancelled nor fully refunded. */
export function orderAddressOpenToSeller(order: OrderState): boolean {
  return (order.status ?? "") !== "cancelled" && SELLER_OPEN_PAYMENT_STATES.has(order.payment_status ?? "");
}

/** What a seller reads in place of an address they may not see. */
export function sellerAddressNote(order: OrderState): string {
  if (orderAddressOpenToSeller(order)) return "No address on file.";
  const closed = order.status === "cancelled" || order.payment_status === "cancelled" || order.payment_status === "refunded";
  return closed
    ? "Hidden — this order was cancelled or refunded."
    : "Shown once the buyer's payment is confirmed.";
}

type AddressRow = { id: string; buyer_id?: string | null } & OrderState;
type Viewer = { id: string; isStaff?: boolean };

const BLANK: OrderAddress = { ship_name: null, ship_address: null, ship_city: null, ship_zip: null };

function pick(row: Record<string, unknown>): OrderAddress {
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return { ship_name: text(row["ship_name"]), ship_address: text(row["ship_address"]), ship_city: text(row["ship_city"]), ship_zip: text(row["ship_zip"]) };
}

/**
 * Returns the rows with the four address fields filled in where this viewer may see them, and blank otherwise.
 * Any failure leaves the address blank rather than guessing.
 */
export async function attachOrderAddresses<T extends AddressRow>(client: object, rows: T[], viewer: Viewer): Promise<(T & OrderAddress)[]> {
  if (!rows.length) return [];
  const db = client as any;
  const found = new Map<string, OrderAddress>();
  const ids = rows.map((r) => r.id);
  let lookupMissing = false;
  for (let i = 0; i < ids.length && !lookupMissing; i += 500) {
    const { data, error } = await db.rpc("order_addresses", { _order_ids: ids.slice(i, i + 500) });
    if (error) {
      // PGRST202: the database lookup is not installed yet. Until it is, read the fields the old way and
      // apply the same rule here, so the screens already behave as they will afterwards.
      if (error.code === "PGRST202") { lookupMissing = true; break; }
      return rows.map((r) => ({ ...r, ...BLANK }));
    }
    for (const a of (data ?? []) as Record<string, unknown>[]) found.set(String(a["order_id"]), pick(a));
  }
  if (lookupMissing) {
    found.clear();
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from("orders").select("id,ship_name,ship_address,ship_city,ship_zip").in("id", ids.slice(i, i + 100));
      if (error) return rows.map((r) => ({ ...r, ...BLANK }));
      for (const a of (data ?? []) as Record<string, unknown>[]) {
        const order = byId.get(String(a["id"]));
        if (!order) continue;
        if (viewer.isStaff || order.buyer_id === viewer.id || orderAddressOpenToSeller(order)) found.set(order.id, pick(a));
      }
    }
  }
  return rows.map((r) => ({ ...r, ...(found.get(r.id) ?? BLANK) }));
}
