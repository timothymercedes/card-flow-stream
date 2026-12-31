/**
 * Phone alerts for staff cases: a member's request for staff help (cancellation or return) or an overdue shipment /
 * unpaid refund case. The database writes the bell notice once per staff member per case and queues one phone alert;
 * this step takes each queued alert exactly once and sends it through the ordinary push sender, which keeps each
 * person's own choices (push on, system notices on, quiet hours) and sends nothing from a preview or a test copy.
 * Normal paid orders and ordinary payment failures never reach this queue.
 */
export type StaffCaseAlert = { user_id: string; body: string; link: string; case_key: string };
export type StaffCaseAlertDeps = {
  claim: () => Promise<StaffCaseAlert[]>;
  push: (userId: string, payload: { title: string; body: string; url: string; tag: string }) => Promise<{ sent: number; skipped: number }>;
};

export function staffAlertTitle(caseKey: string): string {
  return caseKey.startsWith("exception:") ? "Order needs staff attention" : "A member asked for help";
}

export async function deliverStaffCaseAlerts(deps: StaffCaseAlertDeps): Promise<{ claimed: number; sent: number; skipped: number; failed: number }> {
  const out = { claimed: 0, sent: 0, skipped: 0, failed: 0 };
  let rows: StaffCaseAlert[];
  try { rows = await deps.claim(); } catch { return out; }
  out.claimed = rows.length;
  // One alert per person per case, even if the queue ever held a repeat.
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.user_id}|${row.case_key}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const r = await deps.push(row.user_id, { title: staffAlertTitle(row.case_key), body: row.body, url: row.link, tag: `staff:${row.case_key}` });
      out.sent += r.sent; out.skipped += r.skipped;
    } catch { out.failed++; }
  }
  return out;
}

/** The real queue and sender. A missing queue (database change not installed) is an empty queue, never an error. */
export async function deliverStaffCaseAlertsNow() {
  const [{ supabaseAdmin }, { sendPushToUsers }] = await Promise.all([import("@/integrations/supabase/client.server"), import("@/server/push.server")]);
  return deliverStaffCaseAlerts({
    claim: async () => {
      const r = await (supabaseAdmin as any).rpc("staff_case_push_claim", { _limit: 100 });
      return !r.error && Array.isArray(r.data) ? (r.data as StaffCaseAlert[]) : [];
    },
    push: (userId, payload) => sendPushToUsers([userId], payload, "system"),
  });
}
