import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { REVIEW_NOTE_MIN } from "./signInAlerts";

export const getRiskQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { riskQueue } = await import("./trustSafety.server");
    return riskQueue(context.userId);
  });

export const getUserActivityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { userActivity } = await import("./trustSafety.server");
    return userActivity(context.userId, data.userId);
  });

export const staffSearchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ term: z.string().trim().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { staffSearch } = await import("./trustSafety.server");
    return staffSearch(context.userId, data.term);
  });

export const screenListingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ listingId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { screenListing } = await import("./trustAppeals.server");
    return screenListing(context.userId, data.listingId);
  });

export const getListingReviewQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { listingReviewQueue } = await import("./trustAppeals.server");
    return listingReviewQueue(context.userId);
  });

export const decideListingReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ checkId: z.string().uuid(), approve: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { decideListingReview } = await import("./trustAppeals.server");
    return decideListingReview(context.userId, data.checkId, data.approve, context.supabase);
  });

export const getMyRestrictionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { myRestrictions } = await import("./trustAppeals.server");
    return myRestrictions(context.userId);
  });

export const getAppealsQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { appealsQueue } = await import("./trustAppeals.server");
    return appealsQueue(context.userId);
  });

export const decideAppealFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ appealId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().min(5).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { decideAppeal } = await import("./trustAppeals.server");
    return decideAppeal(context.userId, data.appealId, data.approve, data.note);
  });

/** Owner and Administrators: payout reductions and orders recorded as outside a seller's control. */
export const getPayoutReductionsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { payoutReductionsOverview } = await import("./trustAppeals.server");
    return payoutReductionsOverview(context.userId);
  });

const alertStatus = z.enum(["open", "resolved", "all"]);
const alertKind = z.enum(["all", "investigation", "routine"]);

/** Owner and Administrators: security alerts, one line per account, a page at a time with exact totals. */
export const getSecurityAlertsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ status: alertStatus.default("open"), kind: alertKind.default("all"), severity: z.enum(["all", "low", "medium", "high", "critical"]).default("all"),
    sinceDays: z.number().int().min(0).max(365).default(0), account: z.string().trim().max(80).default(""), page: z.number().int().min(1).max(100000).default(1) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { securityAlerts } = await import("./trustSafety.server");
    return securityAlerts(context.userId, data);
  });

/** Owner and Administrators: how many alerts are open, for badges and the attention panel. */
export const getSecurityAlertCountsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { securityAlertCounts } = await import("./trustSafety.server");
    return securityAlertCounts(context.userId);
  });

/** Owner and Administrators: one account's alerts, 100 at a time. */
export const getSecurityAccountAlertsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), status: alertStatus, kind: alertKind, offset: z.number().int().min(0).max(1_000_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { securityAccountAlerts } = await import("./trustSafety.server");
    return securityAccountAlerts(context.userId, data);
  });

/** Owner and Administrators: record that open alerts were reviewed, with a written reason. */
export const resolveSecurityAlertsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid().nullable(), note: z.string().trim().min(REVIEW_NOTE_MIN, `Write what you checked (at least ${REVIEW_NOTE_MIN} characters).`).max(500),
    scope: z.enum(["routine", "investigation"]), eventId: z.string().uuid().nullable().optional() }).refine((v) => v.scope === "routine" ? !v.eventId : !!v.userId, "Choose the account whose investigation you reviewed.").parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { resolveSecurityAlerts } = await import("./trustSafety.server");
    return resolveSecurityAlerts(context.userId, data.userId, data.note, data.scope, data.eventId ?? null);
  });

/** Owner only: record a staff role change in the administration history and notify the member. */
export const recordStaffRoleChangeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), role: z.enum(["admin", "moderator", "support"]), change: z.enum(["assigned", "removed"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { recordStaffRoleChange } = await import("./trustSafety.server");
    return recordStaffRoleChange(context.userId, data.userId, data.role, data.change);
  });
