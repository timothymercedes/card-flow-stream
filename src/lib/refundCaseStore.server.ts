/**
 * Database store for refund cases (refund_recovery_cases). Server only.
 * The table is a review candidate that is not in the shared database yet, so every call
 * fails closed with RefundStoreUnavailableError when it is missing: a refund that needs
 * the reversal-first flow is then refused instead of being sent without a record.
 * Seller reserve-hold records are written by the database itself when a case is saved.
 */
import type { RefundCase, RefundCaseStore } from "@/lib/refundOrder.server";

type DbError = { code?: string; message?: string } | null;
type Row = {
  case_key: string; environment: "sandbox" | "live"; order_id: string; seller_id: string;
  status: RefundCase["status"]; refund_cents: number; reversed_cents: number; seller_debt_cents: number;
  seller_negative_balance_cents: number; keep_review: boolean; needs_admin_review: boolean;
  review_reason: string | null; stripe_refund_id: string | null; events: RefundCase["events"];
};
/** The two calls this store makes, so tests can stand in for the database. */
export interface RefundCaseDb {
  selectCase(caseKey: string): Promise<{ data: Row | null; error: DbError }>;
  upsertCase(row: Row): Promise<{ error: DbError }>;
}

export class RefundStoreUnavailableError extends Error {
  constructor() { super("Refund records are not available yet"); this.name = "RefundStoreUnavailableError"; }
}
// 42P01: table missing in Postgres; PGRST205/PGRST204: not in the API's schema cache.
const missing = (e: DbError) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204");

export function databaseRefundCaseStore(db: RefundCaseDb): RefundCaseStore {
  return {
    async load(caseKey) {
      const { data, error } = await db.selectCase(caseKey);
      if (missing(error)) throw new RefundStoreUnavailableError();
      if (error) throw new Error("Refund record could not be read");
      if (!data) return null;
      return {
        caseKey: data.case_key, orderId: data.order_id, sellerId: data.seller_id, environment: data.environment,
        status: data.status, refundCents: Number(data.refund_cents), reversedCents: Number(data.reversed_cents),
        sellerDebtCents: Number(data.seller_debt_cents), sellerNegativeBalanceCents: Number(data.seller_negative_balance_cents),
        keepReview: data.keep_review, needsAdminReview: data.needs_admin_review, reviewReason: data.review_reason,
        refundId: data.stripe_refund_id, events: Array.isArray(data.events) ? data.events : [],
      };
    },
    async save(c) {
      const { error } = await db.upsertCase({
        case_key: c.caseKey, environment: c.environment, order_id: c.orderId, seller_id: c.sellerId, status: c.status,
        refund_cents: c.refundCents, reversed_cents: c.reversedCents, seller_debt_cents: c.sellerDebtCents,
        seller_negative_balance_cents: c.sellerNegativeBalanceCents, keep_review: c.keepReview,
        needs_admin_review: c.needsAdminReview, review_reason: c.reviewReason, stripe_refund_id: c.refundId,
        // Keep the newest 200 notes so one case can never grow without limit.
        events: c.events.slice(-200),
      });
      if (missing(error)) throw new RefundStoreUnavailableError();
      if (error) throw new Error("Refund record could not be saved");
    },
  };
}

/** The real database, through the server credential (browsers can only read, and only staff). */
export function supabaseRefundCaseDb(admin: { from(table: string): any }): RefundCaseDb {
  return {
    selectCase: async (caseKey) => await admin.from("refund_recovery_cases").select("*").eq("case_key", caseKey).maybeSingle(),
    upsertCase: async (row) => await admin.from("refund_recovery_cases").upsert(row, { onConflict: "case_key" }),
  };
}
