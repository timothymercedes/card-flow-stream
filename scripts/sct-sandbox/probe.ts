// Read-only configuration probe. Prints no credentials. Live calls are GET-only.
import { createStripeClient, getStripe } from "../../src/lib/paymentClients.server";

async function main() {
  for (const env of ["sandbox", "live"] as const) {
    const s = createStripeClient(env);
    const acct = await s.accounts.retrieve();
    const hooks = await s.webhookEndpoints.list({ limit: 20 });
    console.log(`\n== ${env}: account ${acct.id} charges=${acct.charges_enabled} payouts=${acct.payouts_enabled} country=${acct.country}`);
    for (const h of hooks.data) console.log(`  hook ${h.status} livemode=${h.livemode} ${h.url}\n    events(${h.enabled_events.length}): ${h.enabled_events.join(", ")}`);
    try {
      const connected = await s.accounts.list({ limit: 5 });
      console.log(`  connected accounts visible: ${connected.data.length}${connected.has_more ? "+" : ""}`,
        connected.data.map((a) => `${a.id.slice(0, 9)}… ${a.type} charges=${a.charges_enabled} payouts=${a.payouts_enabled} transfers=${a.capabilities?.transfers}`));
    } catch (e) { console.log("  connect list error:", (e as Error).message); }
    const bal = await s.balance.retrieve();
    console.log("  balance available:", bal.available.map((b) => `${b.amount} ${b.currency}`), "pending:", bal.pending.map((b) => `${b.amount} ${b.currency}`));
  }
  try {
    const legacy = getStripe();
    const a = await legacy.accounts.retrieve();
    const hooks = await legacy.webhookEndpoints.list({ limit: 20 });
    console.log(`\n== legacy direct key: account ${a.id}`);
    for (const h of hooks.data) console.log(`  hook ${h.status} livemode=${h.livemode} ${h.url}\n    events(${h.enabled_events.length}): ${h.enabled_events.join(", ")}`);
    const pay = await legacy.accounts.retrieve();
    console.log("  payout schedule:", JSON.stringify(pay.settings?.payouts?.schedule));
  } catch (e) { console.log("legacy key error:", (e as Error).message); }
}
main().catch((e) => { console.error("probe failed:", e?.message); process.exit(1); });
