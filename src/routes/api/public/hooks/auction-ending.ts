import { createFileRoute } from "@tanstack/react-router";
import { monitorScheduledJob } from "@/lib/scheduledJobMonitor.server";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { dueWindow } from "@/lib/auctionEnding";

async function run() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sendPushToUsers } = await import("@/server/push.server");
  const now = Date.now();
  const { data: listings } = await supabaseAdmin.from("listings")
    .select("id,title,auction_ends_at,seller_id")
    .eq("is_auction", true).eq("is_demo", false)
    .gt("auction_ends_at", new Date(now).toISOString())
    .lte("auction_ends_at", new Date(now + 65 * 60000).toISOString())
    .limit(500);
  let sent = 0;
  for (const l of listings ?? []) {
    const w = dueWindow(l.auction_ends_at as string, now);
    if (!w) continue;
    const { data: bids } = await supabaseAdmin.from("listing_bids").select("user_id").eq("listing_id", l.id).limit(1000);
    const users = [...new Set((bids ?? []).map(b => b.user_id))].filter(u => u !== l.seller_id);
    if (!users.length) continue;
    // Claim first: only users whose row is new get alerted, so retries never double-send.
    const { data: claimed } = await supabaseAdmin.from("auction_ending_alerts")
      .upsert(users.map(u => ({ listing_id: l.id, user_id: u, alert_window: w })), { onConflict: "listing_id,user_id,alert_window", ignoreDuplicates: true })
      .select("user_id");
    const ids = (claimed ?? []).map(c => c.user_id);
    if (!ids.length) continue;
    const label = w === "1h" ? "1 hour" : "10 minutes";
    // The seller-written listing title stays on the listing page; alerts use fixed wording (security rule).
    const body = `⏳ An auction you bid on ends in about ${label}. Check your bid!`;
    const link = `/market/${l.id}`;
    await supabaseAdmin.from("notifications").insert(ids.map(uid => ({ user_id: uid, type: "offer", body, link })));
    const awake: string[] = [];
    await Promise.all(ids.map(async uid => {
      const { data } = await (supabaseAdmin as any).rpc("is_in_quiet_hours", { _user_id: uid });
      if (!data) awake.push(uid);
    }));
    if (awake.length) await sendPushToUsers(awake, { title: "Auction ending soon", body, url: link, tag: `ending-${w}-${l.id}` }, "bids");
    sent += ids.length;
  }
  // Members who saved an auction (and kept its alerts on) are told once when it is about to end. The step exists only
  // after the saved-alerts package is approved and applied; until then it is absent and nothing happens.
  const saved = await (supabaseAdmin as any).rpc("saved_auction_ending_alerts_due", { _within_minutes: 60 });
  if (saved.error && !["PGRST202", "42883"].includes(saved.error.code ?? "")) console.error("[auction-ending] saved-item alerts", saved.error.code, saved.error.message);
  // Auctions whose timer has run out are completed for their highest bidder, who then pays through the normal checkout.
  let ended: { completed: number; waiting: number } | null = null;
  try { ended = await (await import("@/lib/auctionWin.server")).completeEndedAuctions(supabaseAdmin); }
  catch (e) { console.error("[auction-ending] completing ended auctions failed", (e as Error).message); }
  return { sent, savedItemAlerts: saved.error ? null : Number(saved.data ?? 0), ended };
}

export const Route = createFileRoute("/api/public/hooks/auction-ending")({
  server: { handlers: { POST: monitorScheduledJob("auction-ending", async ({ request }) => {
    const fail = await authenticateCronRequest(request);
    if (fail) return fail;
    return Response.json(await run());
  }) } },
});
