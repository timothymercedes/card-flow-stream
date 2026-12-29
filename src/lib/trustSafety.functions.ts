import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

/** Owner and Administrators: security alerts grouped into one investigation per account. */
export const getSecurityAlertsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { securityAlerts } = await import("./trustSafety.server");
    return securityAlerts(context.userId);
  });

/** Owner and Administrators: record that one account's open alerts were reviewed, with a written reason. */
export const resolveSecurityAlertsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), note: z.string().trim().min(10, "Write what you checked (at least 10 characters).").max(500), scope: z.enum(["all", "routine"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaffCodeUnlocked(context.supabase);
    const { resolveSecurityAlerts } = await import("./trustSafety.server");
    return resolveSecurityAlerts(context.userId, data.userId, data.note, data.scope ?? "all");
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
