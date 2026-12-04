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
  // Late-failure recovery columns (stage2c). Absent on a database without that step.
  refund_attempts?: number; recheck_count?: number; next_check_at?: string | null; last_checked_at?: string | null; manual_refund_required?: boolean;
};
export type RefundAlertRow = { alert_key: string; case_key: string; environment: "sandbox" | "live"; kind: string; detail: string };
/** The two calls this store makes, so tests can stand in for the database. */
export interface RefundCaseDb {
  selectCase(caseKey: string): Promise<{ data: Row | null; error: DbError }>;
  upsertCase(row: Row): Promise<{ error: DbError }>;
  /** Cases whose next re-read is due (late-failure recovery). */
  dueCases?(nowIso: string, limit: number): Promise<{ data: { case_key: string }[] | null; error: DbError }>;
  /** One staff alert per key; a repeat is reported as error code 23505. */
  insertAlert?(row: RefundAlertRow): Promise<{ error: DbError }>;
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
        refundAttempts: Number(data.refund_attempts ?? 0), recheckCount: Number(data.recheck_count ?? 0),
        nextCheckAt: data.next_check_at ?? null, lastCheckedAt: data.last_checked_at ?? null, manualRefundRequired: data.manual_refund_required === true,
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
        // A database without the stage2c columns refuses these, and the refund is then refused, not sent unrecorded.
        refund_attempts: c.refundAttempts ?? 0, recheck_count: c.recheckCount ?? 0, next_check_at: c.nextCheckAt ?? null,
        last_checked_at: c.lastCheckedAt ?? null, manual_refund_required: c.manualRefundRequired === true,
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
    dueCases: async (nowIso, limit) => await admin.from("refund_recovery_cases").select("case_key").lte("next_check_at", nowIso).order("next_check_at", { ascending: true }).limit(limit),
    insertAlert: async (row) => await admin.from("refund_recovery_alerts").insert(row),
  };
}

/** Staff alerts in the database: one row per alert key, so a repeated check never alerts twice. */
export function databaseRefundAlerts(db: RefundCaseDb): { raise(a: { alertKey: string; caseKey: string; environment: "sandbox" | "live"; kind: string; detail: string }): Promise<boolean> } {
  return {
    async raise(a) {
      if (!db.insertAlert) throw new RefundStoreUnavailableError();
      const { error } = await db.insertAlert({ alert_key: a.alertKey, case_key: a.caseKey, environment: a.environment, kind: a.kind, detail: a.detail });
      if (!error) { console.error(`[refund-recovery] staff alert ${a.kind} for ${a.caseKey}`); return true; }
      if (error.code === "23505") return false;
      if (missing(error)) throw new RefundStoreUnavailableError();
      throw new Error("Refund alert could not be saved");
    },
  };
}
/** Due cases from the database. */
export function databaseRefundQueue(db: RefundCaseDb): { due(nowIso: string, limit: number): Promise<string[]> } {
  return {
    async due(nowIso, limit) {
      if (!db.dueCases) throw new RefundStoreUnavailableError();
      const { data, error } = await db.dueCases(nowIso, limit);
      if (missing(error)) throw new RefundStoreUnavailableError();
      if (error) throw new Error("Refund records could not be read");
      return (data ?? []).map((r) => r.case_key);
    },
  };
}
