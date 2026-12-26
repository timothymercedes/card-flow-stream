// Server-only recording of label costs for Shipping Margin Revenue.
// Label cost is private: it is written only to the owner/admin-only label cost table, never to the
// order row or the tracking history that buyers and sellers can read.
import { labelEnvironment } from "./shippingMargin";

type Db = { rpc: (fn: string, args?: any) => any; from: (table: string) => any };

/** PGRST202 / 42883 = the approved database change is not installed yet. */
const notInstalled = (e: any) => e?.code === "PGRST202" || e?.code === "42883" || e?.code === "PGRST205" || e?.code === "42P01";

async function alertOwner(db: Db, kind: string, orderId: string | null, details: Record<string, unknown>) {
  try { await db.from("financial_integrity_alerts").insert({ severity: "critical", kind, order_id: orderId, details }); }
  catch (e) { console.error("shipping margin alert failed", kind, e); }
}

export async function recordLabelPurchase(db: Db, input: { orderId: string; transactionId: string | null; costCents: number; carrier: string | null; service: string | null; /** Set by a provider other than Shippo. */ environment?: "production" | "test" | null }) {
  const environment = input.environment !== undefined ? input.environment : labelEnvironment(process.env["SHIPPO_API_KEY"]);
  if (!input.transactionId || !environment) {
    await alertOwner(db, "label_cost_not_recorded", input.orderId, { reason: !environment ? "unknown label environment" : "missing carrier transaction" });
    return { recorded: false as const, reason: "invalid" as const };
  }
  const { data, error } = await db.rpc("record_label_purchase", {
    _order_id: input.orderId, _transaction_id: input.transactionId, _cost_cents: input.costCents,
    _carrier: input.carrier, _service: input.service, _environment: environment, _currency: "USD",
  });
  if (error) {
    // The shipping ledger is its own record: postage is written there even where the label-cost table is absent.
    if (notInstalled(error)) {
      await (await import("./shippingLedger.server")).recordPostagePurchased(db, input.orderId, environment, input.transactionId, input.costCents);
      // The seller's part of this postage is its own record and does not depend on the label-cost table.
      await (await import("./sellerPostage.server")).chargePackagePostage(db, { orderId: input.orderId, transactionId: input.transactionId, costCents: input.costCents, environment });
      return { recorded: false as const, reason: "not_installed" as const };
    }
    // The cost itself stays out of the alert; the carrier transaction is enough to recover it.
    await alertOwner(db, "label_cost_not_recorded", input.orderId, { transaction_id: input.transactionId, error: String(error.message ?? error).slice(0, 200) });
    return { recorded: false as const, reason: "error" as const };
  }
  await (await import("./shippingLedger.server")).recordPostagePurchased(db, input.orderId, environment, input.transactionId, input.costCents);
  await (await import("./sellerPostage.server")).chargePackagePostage(db, { orderId: input.orderId, transactionId: input.transactionId, costCents: input.costCents, environment });
  return { recorded: data !== "not_tracked", result: String(data) };
}

export async function recordLabelRefund(db: Db, input: { orderId: string | null; transactionId: string; refundId: string | null; status: string }) {
  const { data, error } = await db.rpc("record_label_refund", {
    _transaction_id: input.transactionId, _refund_id: input.refundId, _status: input.status, _refund_cents: null,
  });
  if (error) {
    if (notInstalled(error)) {
      if (input.orderId && String(input.status).toUpperCase() === "SUCCESS") {
        await (await import("./shippingLedger.server")).recordPostageRefunded(db, input.orderId, input.transactionId);
        await (await import("./sellerPostage.server")).sellerPostageRefunded(db, input.orderId, input.transactionId);
      }
      return { recorded: false as const, reason: "not_installed" as const };
    }
    await alertOwner(db, "label_refund_not_recorded", input.orderId, { transaction_id: input.transactionId, error: String(error.message ?? error).slice(0, 200) });
    return { recorded: false as const, reason: "error" as const };
  }
  // Postage comes back on the shipping ledger only once the carrier confirms the refund.
  if (input.orderId && String(input.status).toUpperCase() === "SUCCESS") {
    await (await import("./shippingLedger.server")).recordPostageRefunded(db, input.orderId, input.transactionId);
    await (await import("./sellerPostage.server")).sellerPostageRefunded(db, input.orderId, input.transactionId);
  }
  return { recorded: true as const, result: String(data) };
}

/** Asks the carrier about label refunds still waiting, and records each confirmed or declined one once. */
export async function syncPendingLabelRefunds(db: Db, getRefund: (refundId: string) => Promise<{ status?: string } | null>, limit = 50) {
  const out = { checked: 0, confirmed: 0, denied: 0, installed: true };
  const { data, error } = await db.from("shipping_label_costs").select("transaction_id, order_id, refund_id")
    .eq("refund_status", "requested").not("refund_id", "is", null).limit(limit);
  if (error) { out.installed = !notInstalled(error); return out; }
  for (const row of (data ?? []) as Array<{ transaction_id: string; order_id: string; refund_id: string }>) {
    // EasyPost confirms its own refunds by signed notice; asking Shippo about them would never settle.
    if (/^shp_[a-z0-9]+$/i.test(row.transaction_id)) continue;
    out.checked++;
    const refund = await getRefund(row.refund_id).catch(() => null);
    const status = String(refund?.status ?? "").toUpperCase();
    if (status !== "SUCCESS" && status !== "ERROR") continue;
    const r = await recordLabelRefund(db, { orderId: row.order_id, transactionId: row.transaction_id, refundId: row.refund_id, status });
    if (!r.recorded) continue;
    if (status === "SUCCESS") await (await import("./postageRefundCompletion.server")).releaseConfirmedTrackedRefund(db, row.order_id, row.transaction_id);
    else await db.from("orders").update({ label_refund_status: status }).eq("id", row.order_id).eq("label_transaction_id", row.transaction_id).in("label_refund_status", ["QUEUED", "PENDING"]);
    if (status === "SUCCESS") out.confirmed++; else out.denied++;
  }
  return out;
}
