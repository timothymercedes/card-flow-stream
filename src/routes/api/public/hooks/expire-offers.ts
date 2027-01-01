/**
 * Cron endpoint — release authorizations on stale offers.
 * Called by pg_cron every 5 minutes with the project anon key.
 */
import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { expireOffersInternal } from "@/lib/offers.functions";
import { requireCronSecret } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/expire-offers")({
  server: {
    handlers: {
      POST: monitorScheduledJob("expire-offers", async ({ request }) => {
        const unauthorized = requireCronSecret(request);
        if (unauthorized) return unauthorized;
        {
          // The live-show step and the two release steps are independent: a problem in one never stops the others.
          let result: Record<string, unknown> = {}, liveError: string | null = null;
          try { result = (await expireOffersInternal()) as Record<string, unknown>; }
          catch (e) { console.error("expire-offers cron failed", e); liveError = e instanceof Error ? e.message : "unknown"; }
          // Marketplace accepted offers left unpaid for 3 hours go back on sale (only once its server setting holds a switch-on time). A problem here never stops the check above.
          let acceptedOffers: unknown = { enabled: false };
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { expireDueAcceptedOffers, remindUnpaidAcceptedOffers } = await import("@/lib/acceptedOfferRelease.server");
            const reminders = await remindUnpaidAcceptedOffers(supabaseAdmin).catch((e: unknown) => { console.error("accepted-offer reminder failed", e); return { error: true }; });
            acceptedOffers = { ...(await expireDueAcceptedOffers(supabaseAdmin)), reminders };
          } catch (e) { console.error("accepted-offer expiry failed", e); acceptedOffers = { error: true }; }
          // Negotiations whose chosen counteroffer window ran out expire and both sides are told. Nothing is held during a negotiation.
          let negotiations: unknown = { enabled: false };
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data, error } = await supabaseAdmin.rpc("expire_listing_negotiations");
            negotiations = error ? { error: true } : { expired: Number(data ?? 0) };
          } catch (e) { console.error("negotiation expiry failed", e); negotiations = { error: true }; }
          // Accepted Vault offers left unpaid give their held items back. Does nothing until Vault offers are switched on.
          let vaultOffers: unknown = { enabled: false };
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { expireDueVaultOffers } = await import("@/lib/vaultOfferCheckout.server");
            vaultOffers = await expireDueVaultOffers(supabaseAdmin);
          } catch (e) { console.error("vault-offer expiry failed", e); vaultOffers = { error: true }; }
          // Live Smart Checkout: ended shows are settled, holds near their bank deadline are captured early. Off unless switched on.
          let smartCheckout: unknown = { enabled: false };
          try {
            const smart = await import("@/lib/liveSmartCheckout.server");
            if (await smart.smartCheckoutOn()) smartCheckout = await smart.sweepSmartCheckout();
          } catch (e) { console.error("smart checkout sweep failed", e); smartCheckout = { error: true }; }
          // Live wins still unpaid 30 minutes after their show ended expire. Off until the Owner switches it on.
          let unpaidWins: unknown = { enabled: false };
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { expireUnpaidWins } = await import("@/lib/unpaidWinExpiry.server");
            const { unpaidWinProcessorCheck } = await import("@/lib/unpaidWinProviderCheck.server");
            // Nothing expires unless the Owner's setting is on AND the card processor answers "all clear" for that order.
            unpaidWins = await expireUnpaidWins(supabaseAdmin, { close: unpaidWinProcessorCheck() });
          } catch (e) { console.error("unpaid win expiry failed", e); unpaidWins = { error: true }; }
          if (liveError) return Response.json({ ok: false, error: liveError, acceptedOffers, vaultOffers, negotiations, smartCheckout, unpaidWins }, { status: 500 });
          return Response.json({ ok: true, ...result, acceptedOffers, vaultOffers, negotiations, smartCheckout, unpaidWins });
        }
      }),
    },
  },
});
