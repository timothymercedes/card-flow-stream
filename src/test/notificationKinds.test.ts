import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// The notice rules in the database accept only these kinds; any other kind is refused and the member is never told.
const ACCEPTED = new Set(["won", "sale", "order", "payment", "payment_failed", "payment_pending", "follow", "new_follower", "like", "comment", "mention", "reply", "dm", "message",
  "collab_invite", "collab_join", "collab_request", "collab_accepted", "giveaway", "giveaway_win", "tip", "shoutout", "ko_request", "ko_accepted", "verification",
  "verification_request", "seller_agreement_reaccept", "dispute", "dispute_update", "dispute_opened", "dispute_evidence_submitted", "dispute_status_changed",
  "dispute_escalated", "dispute_resolved", "report_filed", "report_resolved", "admin_warning_issued", "admin_note", "shipping", "shipped", "delivered", "listing",
  "listing_sold", "offer", "system", "announcement", "warning", "support", "seller_live", "order_packed", "order_ready_for_dropoff", "order_shipped", "order_delivered", "order_cancelled"]);
// Money, shipping and auction notices that were silently refused before Dec 12 2026.
const FILES = ["src/lib/stripeWebhook.server.ts", "src/lib/orderRefund.server.ts", "src/lib/shippo.functions.ts", "src/lib/order-actions.functions.ts"];
const hooks = "src/routes/api/public/hooks";
for (const f of readdirSync(hooks)) if (statSync(join(hooks, f)).isFile()) FILES.push(join(hooks, f));

describe("notices sent for payments, refunds, shipping and auctions", () => {
  it("use only kinds the notice rules accept", () => {
    const refused: string[] = [];
    for (const file of FILES) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/from\("notifications"\)\s*\.?insert\(([\s\S]{0,600}?)\);/g)) {
        for (const t of (m[1] ?? "").matchAll(/type: "([a-z_]+)"/g)) if (!ACCEPTED.has(t[1] ?? "")) refused.push(`${file}: ${t[1]}`);
      }
    }
    expect(refused).toEqual([]);
  });
});
