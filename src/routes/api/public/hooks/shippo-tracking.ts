// Shippo tracking webhook — receives genuine carrier scan/transit/delivery updates.
// TEST/sample events are retained as simulations and never release seller earnings.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createHash } from "crypto";
import { verifyShippoWebhook } from "@/lib/shippoWebhookAuth.server";
import { verifiedSingleOrderCarrierEvent, applyLiveCarrierEntry, recoverLiveTestTracking, carrierEventKey, notifyCarrierEvent } from "@/lib/teamLiveTracking.server";
import { claimCarrierEvent, supabaseClaimStore } from "@/lib/carrierEventClaim.server";
import { LIVE_TEST_ORDER } from "@/lib/teamLiveShipping";

type ShippoStatus = "UNKNOWN" | "PRE_TRANSIT" | "TRANSIT" | "DELIVERED" | "RETURNED" | "FAILURE";

function mapStatus(s: ShippoStatus, hasFirstScan: boolean): string | null {
  switch (s) {
    case "PRE_TRANSIT": return "label_created";
    case "TRANSIT": return hasFirstScan ? "in_transit" : "shipped";
    case "DELIVERED": return "delivered";
    case "RETURNED": return "returned";
    case "FAILURE": return "delivery_failed";
    default: return null;
  }
}

export const Route = createFileRoute("/api/public/hooks/shippo-tracking")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        const secret = process.env.SHIPPO_WEBHOOK_SECRET;
        const token = process.env.SHIPPO_WEBHOOK_TOKEN;
        if (!secret && !token) console.error("[shippo-tracking] no webhook secret or token configured — rejecting webhook");
        const ok = verifyShippoWebhook({
          rawBody: raw,
          authSignature: request.headers.get("shippo-auth-signature"),
          legacySignature: request.headers.get("x-shippo-signature") || request.headers.get("shippo-signature"),
          urlToken: new URL(request.url).searchParams.get("token"),
          secret, token,
        });
        if (!ok) return new Response("invalid signature", { status: 401 });

        let body: any;
        try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
        if (body?.event !== "track_updated") {
          return new Response(JSON.stringify({ ok: true, ignored: "not a tracking event" }), { status: 200 });
        }

        const data = body?.data ?? body;
        const trackingNumber: string | undefined = data?.tracking_number;
        const status: ShippoStatus = (data?.tracking_status?.status || "UNKNOWN") as ShippoStatus;
        const statusDetails: string = data?.tracking_status?.status_details || "";
        const occurredAt: string = data?.tracking_status?.status_date || new Date().toISOString();
        const location: string = [data?.tracking_status?.location?.city, data?.tracking_status?.location?.state, data?.tracking_status?.location?.country].filter(Boolean).join(", ");
        const metadata: string | undefined = data?.metadata;
        // Shippo documents TEST labels/sample tracking as simulations. They are useful for
        // integration acceptance, but are not carrier-authorized delivery evidence.
        const testProvider = (process.env.SHIPPO_API_KEY ?? "").startsWith("shippo_test_");
        let simulated = testProvider || body?.test === true || data?.test === true
          || /^SHIPPO_(PRE_TRANSIT|TRANSIT|DELIVERED|RETURNED|FAILURE|UNKNOWN)$/.test(trackingNumber ?? "");
        if (!trackingNumber && !metadata) return new Response("missing tracking", { status: 400 });

        const eventKey = createHash("sha256")
          .update([trackingNumber || "", metadata || "", status, data?.tracking_status?.status_date || "", statusDetails, simulated ? "test" : "live"].join("|"))
          .digest("hex");
        // Claims count as done only once processed_at is set (finishEvent); a failed attempt is
        // released and a crashed one is taken over later, so a duplicate never blocks an unfinished event.
        const store = supabaseClaimStore(supabaseAdmin as any);
        const claimEvent = async (orderId: string | null) => {
          const r = await claimCarrierEvent(store, eventKey, orderId, status);
          if (r === "claimed") return { claimed: true as const };
          if (r === "duplicate") return { claimed: false as const, duplicate: true as const };
          return { claimed: false as const, duplicate: false as const };
        };
        const releaseEvent = async () => { await store.fail(eventKey, "processing failed"); };
        const finishEvent = async () => (await store.finish(eventKey)) === true;

        // Trade shipments: metadata "trade:<tradeId>:<from|to>".
        const tradeMatch = metadata ? /^trade:([0-9a-f-]{36}):(from|to)$/i.exec(metadata) : null;
        if (tradeMatch) {
          const claim = await claimEvent(null);
          if (claim.duplicate) return new Response(JSON.stringify({ ok: true, duplicate: true }), { status: 200 });
          if (!claim.claimed) return new Response("retry", { status: 500 });
          if (simulated) {
            await finishEvent();
            return new Response(JSON.stringify({ ok: true, simulated: true, deliveryEvidence: false }), { status: 200 });
          }
          const { error } = await supabaseAdmin.rpc("record_trade_shipment_status" as any, {
            _trade_id: tradeMatch[1], _side: tradeMatch[2]!.toLowerCase(), _tracking: trackingNumber ?? null,
            _status: status, _raw: data,
          });
          if (error) {
            console.error("[shippo-tracking] trade rpc error", error);
            await releaseEvent();
            return new Response("retry", { status: 500 });
          }
          await finishEvent();
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }

        // Find order — prefer metadata (we set it = order.id), else tracking_number.
        let orderId: string | null = null;
        if (metadata && /^[0-9a-f-]{36}$/i.test(metadata)) orderId = metadata;
        if (!orderId && trackingNumber) {
          const { data: o, error } = await supabaseAdmin
            .from("orders").select("id, first_scan_at").eq("tracking_number", trackingNumber).maybeSingle();
          if (error) return new Response("retry", { status: 500 });
          orderId = o?.id ?? null;
        }
        if (!orderId) {
          // Persist provider-authorized samples even without an order so their receipt and
          // replay behavior are observable; they still have no delivery/payout effect.
          if (simulated) {
            const claim = await claimEvent(null);
            if (claim.duplicate) return new Response(JSON.stringify({ ok: true, duplicate: true, simulated: true, deliveryEvidence: false }), { status: 200 });
            if (!claim.claimed) return new Response("retry", { status: 500 });
            await finishEvent();
            return new Response(JSON.stringify({ ok: true, simulated: true, deliveryEvidence: false, ignored: "order not found" }), { status: 200 });
          }
          return new Response(JSON.stringify({ ok: true, ignored: "order not found" }), { status: 200 });
        }

        const { data: order, error: orderError } = await supabaseAdmin
          .from("orders").select("first_scan_at, tracking_number").eq("id", orderId).maybeSingle();
        if (orderError) return new Response("retry", { status: 500 });
        // Metadata must agree with the order's current label (a refunded/replaced label is ignored).
        if (!order || !trackingNumber || !order.tracking_number || order.tracking_number !== trackingNumber) {
          return new Response(JSON.stringify({ ok: true, ignored: "stale label" }), { status: 200 });
        }

        // The test key remains installed. Only the persisted, purchased live label of the single
        // authorized order may override simulation, and its scan must be re-read from Shippo Live.
        // Shippo can send the webhook before its own record shows the scan, so an unconfirmed scan is
        // never stored as a simulation: the carrier history is replayed now and Shippo is asked to retry.
        if (testProvider && !body?.test && !data?.test && orderId === LIVE_TEST_ORDER) {
          const entry = data?.tracking_status ?? {};
          let verified = false;
          try { verified = await verifiedSingleOrderCarrierEvent(supabaseAdmin, orderId, trackingNumber, status, entry.status_date); } catch { verified = false; }
          if (verified) {
            const r = await applyLiveCarrierEntry(supabaseAdmin, trackingNumber, entry, data?.eta ?? null, "shippo_webhook");
            if (r === "applied" || r === "duplicate") return new Response(JSON.stringify({ ok: true, ...(r === "duplicate" ? { duplicate: true } : {}) }), { status: 200 });
            return new Response("retry", { status: 503 });
          }
          try { await recoverLiveTestTracking(supabaseAdmin); } catch (e) { console.error("[shippo-tracking] recovery after unconfirmed scan failed", e instanceof Error ? e.message : "error"); }
          const done = await store.isProcessed(carrierEventKey(trackingNumber, LIVE_TEST_ORDER, entry));
          if (done) return new Response(JSON.stringify({ ok: true, recovered: true }), { status: 200 });
          return new Response("carrier verification pending", { status: 503 });
        }
        // A scan the five-minute recovery pass already recorded is never recorded or notified a second time.
        if (!simulated) {
          const { scanAlreadyRecorded } = await import("@/lib/trackingRecovery.server");
          if (await scanAlreadyRecorded(supabaseAdmin as any, orderId, status, data?.tracking_status?.status_date)) return new Response(JSON.stringify({ ok: true, duplicate: true }), { status: 200 });
        }
        const claim = await claimEvent(orderId);
        if (claim.duplicate) return new Response(JSON.stringify({ ok: true, duplicate: true }), { status: 200 });
        if (!claim.claimed) return new Response("retry", { status: 500 });

        if (simulated) {
          const { error } = await supabaseAdmin.from("shipment_events").insert({
            order_id: orderId,
            source: "shippo_simulation",
            tracking_status: status,
            location: location || null,
            message: `Simulated ${status} event — not carrier delivery or payout evidence`,
            raw: { ...data, test: true },
            occurred_at: occurredAt,
          } as any);
          if (error) {
            console.error("[shippo-tracking] simulation history error", error);
            await releaseEvent();
            return new Response("retry", { status: 500 });
          }
          await finishEvent();
          return new Response(JSON.stringify({ ok: true, simulated: true, deliveryEvidence: false }), { status: 200 });
        }

        const mapped = mapStatus(status, !!order.first_scan_at);
        if (mapped) {
          const { error } = await supabaseAdmin.rpc("set_order_shipping_status" as any, {
            _order_id: orderId,
            _status: mapped,
            _source: "shippo_webhook",
            _tracking_status: status,
            _location: location || null,
            _message: statusDetails || null,
            _raw: data,
          });
          if (error) {
            console.error("[shippo-tracking] rpc error", error);
            await releaseEvent();
            return new Response("retry", { status: 500 });
          }
        } else {
          const { error } = await supabaseAdmin.from("shipment_events").insert({
            order_id: orderId,
            source: "shippo_webhook",
            tracking_status: status,
            location: location || null,
            message: statusDetails || null,
            raw: data,
            occurred_at: occurredAt,
          } as any);
          if (error) {
            console.error("[shippo-tracking] shipment history error", error);
            await releaseEvent();
            return new Response("retry", { status: 500 });
          }
        }

        if (await finishEvent()) await notifyCarrierEvent(supabaseAdmin, orderId, data?.tracking_status ?? {}, !order.first_scan_at);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200, headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
