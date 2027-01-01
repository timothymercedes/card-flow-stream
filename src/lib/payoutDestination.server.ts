// Server-only: the seller's own payout destination, read from the payment provider for the environment this request
// runs in (real and test accounts are kept apart), and the record of what the seller confirmed for one withdrawal.
import { DESTINATION_CONFIRMED_ACTION, describePayoutDestination, type ConfirmedDestination, type DestinationRead } from "./payoutDestination";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/** Only the seller's own account is ever described; an account that does not name this seller reads as unavailable. */
export async function readSellerPayoutDestination(db: Db, userId: string): Promise<DestinationRead & { account?: string }> {
  const { currentConnectEnv, connectStripe } = await import("./connectEnv.server");
  const { connectTable } = await import("./connectStatus");
  let env: ReturnType<typeof currentConnectEnv>;
  try { env = currentConnectEnv(); } catch { return { state: "unavailable" }; }
  const { data: row, error } = await db.from(connectTable(env)).select("stripe_account_id").eq("seller_id", userId).maybeSingle();
  if (error) return { state: "unavailable" };
  if (!row) return { state: "none" };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const account: any = await connectStripe(env).accounts.retrieve(row.stripe_account_id);
    if (account?.id !== row.stripe_account_id || account?.metadata?.["seller_id"] !== userId) return { state: "unavailable" };
    return { state: "ok", ...describePayoutDestination(account), account: row.stripe_account_id };
  } catch { return { state: "unavailable" }; }
}

/** Written before the withdrawal is requested. Staff-only record; holds the masked destination, never a full number. */
export async function recordDestinationConfirmed(db: Db, input: { sellerId: string; requestKey: string; account: string; destination: ConfirmedDestination; amountCents: number; environment: string }): Promise<boolean> {
  try {
    const { error } = await db.from("audit_logs").insert({ actor_id: input.sellerId, action: DESTINATION_CONFIRMED_ACTION, target_type: "payout_request",
      meta: { request_key: input.requestKey, account: input.account, kind: input.destination.kind, last4: input.destination.last4, amount_cents: input.amountCents, environment: input.environment } });
    return !error;
  } catch { return false; }
}

/** What the seller confirmed for this withdrawal. "unreadable" decides nothing; null means no confirmation exists. */
export async function confirmedDestinationFor(db: Db, payoutRequestId: string, sellerId: string): Promise<{ account: string | null; kind: string | null; last4: string | null } | null | "unreadable"> {
  try {
    const req = await db.from("payout_requests").select("request_key").eq("id", payoutRequestId).eq("user_id", sellerId).maybeSingle();
    if (req.error) return "unreadable";
    const key = (req.data as { request_key?: string | null } | null)?.request_key;
    if (!key) return null;
    const rec = await db.from("audit_logs").select("meta").eq("action", DESTINATION_CONFIRMED_ACTION).eq("actor_id", sellerId).eq("meta->>request_key", key).order("created_at", { ascending: false }).limit(1);
    if (rec.error) return "unreadable";
    const meta = ((rec.data ?? []) as Array<{ meta: Record<string, unknown> | null }>)[0]?.meta;
    if (!meta) return null;
    const text = (v: unknown) => (typeof v === "string" && v ? v : null);
    return { account: text(meta["account"]), kind: text(meta["kind"]), last4: text(meta["last4"]) };
  } catch { return "unreadable"; }
}
