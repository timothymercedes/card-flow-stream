// EasyPost notices: tracking updates for labels EasyPost sold, and confirmed label refunds.
// Signed by EasyPost (X-Hmac-Signature); refused when unsigned or when no secret is stored.
// Test-mode notices are kept as simulations and never move an order or a payout.
// A real-postage notice is acted on only once the Owner has released real postage, and a delivery is recorded only
// after EasyPost's own shipment record, read with this app's key, says the same: a notice alone never starts a payout wait.
// Each notice is claimed once, so a repeat changes nothing. A scan of a letter's Intelligent Mail barcode is
// information only: it is never delivery proof.
import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { easyPostKey, getShipment, verifyEasyPostWebhook } from "@/lib/easypost.server";
import { runCarrierEvent, supabaseClaimStore } from "@/lib/carrierEventClaim.server";
import { notifyCarrierEvent, type CarrierEntry } from "@/lib/teamLiveTracking.server";
import { easyPostPackageStep, letterScanNote } from "@/lib/shippingProviders";
import { scanAlreadyRecorded } from "@/lib/trackingRecovery.server";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const MAX_NOTICE_BYTES = 512 * 1024;
/** EasyPost's own record of the shipment must show the same tracking number as delivered. "retry" when it could not be read. */
async function deliveryConfirmed(shipmentId: string, tracking: string): Promise<"confirmed" | "not_confirmed" | "retry"> {
  const s = await getShipment(shipmentId);
  if (!s.ok || !s.body) return s.status === 404 ? "not_confirmed" : "retry";
  return s.body.tracking_code === tracking && s.body.tracker?.status === "delivered" ? "confirmed" : "not_confirmed";
}
const SHIPPO_WORD: Record<string, string> = { pre_transit: "PRE_TRANSIT", in_transit: "TRANSIT", out_for_delivery: "TRANSIT", available_for_pickup: "TRANSIT", delivered: "DELIVERED", return_to_sender: "RETURNED", failure: "FAILURE", error: "FAILURE", cancelled: "FAILURE" };

export const Route = createFileRoute("/api/public/hooks/easypost-tracking")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > MAX_NOTICE_BYTES) return new Response("too large", { status: 413 });
        const signature = request.headers.get("x-hmac-signature");
        // Preserve the existing test secret. Production never falls back to it (or vice versa).
        const productionSigned = verifyEasyPostWebhook(raw, signature, process.env["EASYPOST_PRODUCTION_WEBHOOK_SECRET"]);
        const testSigned = verifyEasyPostWebhook(raw, signature, process.env["EASYPOST_WEBHOOK_SECRET"]);
        if (!productionSigned && !testSigned) return new Response("invalid signature", { status: 401 });
        let body: any;
        try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
        if (body?.mode !== "test" && body?.mode !== "production") return new Response("invalid mode", { status: 400 });
        if (body.mode === "production" ? !productionSigned : !testSigned) return new Response("invalid signature for mode", { status: 401 });
        const kind = String(body?.description ?? "");
        const result = body?.result ?? {};
        const simulated = body?.mode !== "production";
        // Until the Owner releases real postage this app buys none, so a real-postage notice cannot be about its orders.
        if (!simulated && easyPostKey(process.env)?.mode !== "production") return json({ ok: true, ignored: "real postage is not released" });
        const db = supabaseAdmin as any;
        // Loaded only once a notice is verified, so every other page does not carry the postage ledger at start-up.
        const [{ recordEasyPostRefundConfirmed, SRC }, { recordLabelRefund }] = await Promise.all([import("@/lib/shippingProviders.server"), import("@/lib/shippingMargin.server")]);

        if (kind === "refund.successful") {
          // A simulated refund must never clear a production label or seller obligation.
          if (simulated) return json({ ok: true, simulated: true, ignored: "test refund" });
          const shipmentId = String(result?.shipment_id ?? "");
          if (!/^shp_[a-z0-9]+$/i.test(shipmentId)) return json({ ok: true, ignored: "no shipment" });
          // A tracked label also settles its label-cost record; letter postage has none and goes to the ledger alone.
          const { data: labelled, error: findError } = await db.from("orders").select("id").eq("label_transaction_id", shipmentId).maybeSingle();
          if (findError) return new Response("retry", { status: 500 });
          if (labelled) await recordLabelRefund(db, { orderId: labelled.id, transactionId: shipmentId, refundId: shipmentId, status: "SUCCESS" });
          const line = await recordEasyPostRefundConfirmed(db, shipmentId);
          if (line === "failed") return new Response("retry", { status: 500 });
          try {
            const { releaseConfirmedTrackedRefund, releaseConfirmedEnvelopeRefund } = await import("@/lib/postageRefundCompletion.server");
            if (labelled) await releaseConfirmedTrackedRefund(db, labelled.id, shipmentId);
            await releaseConfirmedEnvelopeRefund(db, shipmentId);
          } catch { return new Response("retry", { status: 500 }); }
          return json({ ok: true, ledger: line });
        }
        if (kind !== "tracker.updated" && kind !== "tracker.created") return json({ ok: true, ignored: "not a tracking event" });

        const shipmentId = String(result?.shipment_id ?? "");
        const tracking = String(result?.tracking_code ?? "");
        const status = String(result?.status ?? "unknown");
        if (!/^shp_[a-z0-9]+$/i.test(shipmentId) || !tracking) return json({ ok: true, ignored: "no shipment" });
        const details: any[] = Array.isArray(result?.tracking_details) ? result.tracking_details : [];
        const last = details[details.length - 1] ?? {};
        const occurredAt = typeof last?.datetime === "string" && Number.isFinite(Date.parse(last.datetime)) ? new Date(last.datetime).toISOString() : new Date().toISOString();
        const loc = last?.tracking_location ?? {};
        const location = [loc.city, loc.state, loc.country].filter(Boolean).join(", ") || null;
        const message = typeof last?.message === "string" ? last.message.slice(0, 300) : null;
        const key = createHash("sha256").update(["easypost", shipmentId, tracking, status, last?.datetime ?? "", simulated ? "test" : "live"].join("|")).digest("hex");
        const store = supabaseClaimStore(db);
        const answer = (r: string, extra: Record<string, unknown> = {}) => r === "failed" || r === "busy" ? new Response("retry", { status: 500 }) : json({ ok: true, ...(r === "duplicate" ? { duplicate: true } : {}), ...extra });

        const { data: order, error: orderError } = await db.from("orders").select("id, first_scan_at, tracking_number").eq("label_transaction_id", shipmentId).maybeSingle();
        if (orderError) return new Response("retry", { status: 500 });

        if (!order) {
          // A delivered-order return has its own shipment id. It must not be mistaken for an outbound order, letter or trade.
          const { findOrderReturnForShipment, applyOrderReturnTracking } = await import("@/lib/orderReturnTracking.server");
          const returnRow = await findOrderReturnForShipment(db, shipmentId);
          if (returnRow) {
            if (!simulated && status === "delivered") {
              const checked = await deliveryConfirmed(shipmentId, tracking);
              if (checked === "retry") return new Response("retry", { status: 500 });
              if (checked === "not_confirmed") return json({ ok: true, ignored: "return delivery not confirmed by the carrier record" });
            }
            const r = await runCarrierEvent(store, key, null, status, async () => {
              if (simulated) return;
              await applyOrderReturnTracking(db, { shipmentId, tracking, status, occurredAt });
            });
            return answer(r, { return: true, ...(simulated ? { simulated: true, deliveryEvidence: false } : {}) });
          }
          // Prepaid letter postage is recorded in the order's history only, so the order stays untracked.
          const { data: env, error: envError } = await db.from("shipment_events").select("order_id").eq("source", SRC.envelope).eq("raw->>shipment_id", shipmentId).limit(1);
          if (envError) return new Response("retry", { status: 500 });
          const orderId = (env ?? [])[0]?.order_id as string | undefined;
          if (!orderId) {
            // A PB Trade label: the trade moves only on a real carrier status for the tracking number saved on that side.
            const { data: trade, error: tradeError } = await db.from("trades").select("id,from_label_transaction_id,to_label_transaction_id").or(`from_label_transaction_id.eq.${shipmentId},to_label_transaction_id.eq.${shipmentId}`).limit(1);
            if (tradeError) return new Response("retry", { status: 500 });
            const t = (trade ?? [])[0] as { id: string; from_label_transaction_id: string | null } | undefined;
            if (!t) return json({ ok: true, ignored: "order not found" });
            const side = t.from_label_transaction_id === shipmentId ? "from" : "to";
            if (!simulated && status === "delivered") {
              const checked = await deliveryConfirmed(shipmentId, tracking);
              if (checked === "retry") return new Response("retry", { status: 500 });
              if (checked === "not_confirmed") return json({ ok: true, ignored: "delivery not confirmed by the carrier record" });
            }
            const r = await runCarrierEvent(store, key, null, status, async () => {
              if (simulated) return;
              const { error } = await db.rpc("record_trade_shipment_status", { _trade_id: t.id, _side: side, _tracking: tracking, _status: SHIPPO_WORD[status] ?? "UNKNOWN", _raw: { provider: "easypost", status, status_date: occurredAt } });
              if (error) throw new Error(error.message);
            });
            return answer(r, { trade: true, ...(simulated ? { simulated: true, deliveryEvidence: false } : {}) });
          }
          const r = await runCarrierEvent(store, key, orderId, status, async () => {
            const { error } = await db.from("shipment_events").insert({ order_id: orderId, source: SRC.letterScan, tracking_status: status, location, message: letterScanNote(status), occurred_at: occurredAt, raw: { provider: "easypost", status, test: simulated } });
            if (error) throw new Error(error.message);
          });
          return answer(r, { letter: true, deliveryEvidence: false });
        }

        // A refunded or replaced label is ignored.
        if (!order.tracking_number || order.tracking_number !== tracking) return json({ ok: true, ignored: "stale label" });
        if (simulated) {
          const r = await runCarrierEvent(store, key, order.id, status, async () => {
            const { error } = await db.from("shipment_events").insert({ order_id: order.id, source: "easypost_simulation", tracking_status: status, location, message: `Simulated ${status} event — not carrier delivery or payout evidence`, occurred_at: occurredAt, raw: { provider: "easypost", status, test: true } });
            if (error) throw new Error(error.message);
          });
          return answer(r, { simulated: true, deliveryEvidence: false });
        }
        // Delivery starts the payout wait, so it is taken from EasyPost's own record, never from the notice alone.
        if (status === "delivered") {
          const checked = await deliveryConfirmed(shipmentId, tracking);
          if (checked === "retry") return new Response("retry", { status: 500 });
          if (checked === "not_confirmed") {
            await db.from("financial_integrity_alerts").insert({ severity: "warning", kind: "tracking_notice_not_confirmed", order_id: order.id, details: { provider: "easypost", shipment_id: shipmentId, status } });
            return json({ ok: true, ignored: "delivery not confirmed by the carrier record" });
          }
        }
        const step = easyPostPackageStep(status, !!order.first_scan_at);
        const word = SHIPPO_WORD[status] ?? "UNKNOWN";
        // The same scan may already be on the order through the five-minute recovery pass: never record or announce it twice.
        if (await scanAlreadyRecorded(db, order.id, word, occurredAt)) return json({ ok: true, duplicate: true });
        const entry: CarrierEntry = { status: word, status_date: occurredAt, ...(message ? { status_details: message } : {}), substatus: status === "out_for_delivery" ? { code: "out_for_delivery" } : null };
        const r = await runCarrierEvent(store, key, order.id, status, async () => {
          const { error } = step
            ? await db.rpc("set_order_shipping_status", { _order_id: order.id, _status: step, _source: "carrier_easypost", _tracking_status: word, _location: location, _message: message, _raw: { provider: "easypost", status, status_date: occurredAt } })
            : await db.from("shipment_events").insert({ order_id: order.id, source: "carrier_easypost", tracking_status: word, location, message, occurred_at: occurredAt, raw: { provider: "easypost", status, status_date: occurredAt } });
          if (error) throw new Error(error.message);
        }, () => notifyCarrierEvent(db, order.id, entry, !order.first_scan_at));
        return answer(r);
      },
    },
  },
});
