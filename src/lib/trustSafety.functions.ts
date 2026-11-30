import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getRiskQueueFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { riskQueue } = await import("./trustSafety.server");
    return riskQueue(context.userId);
  });

export const getUserActivityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { userActivity } = await import("./trustSafety.server");
    return userActivity(context.userId, data.userId);
  });

export const staffSearchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ term: z.string().trim().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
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
    const { listingReviewQueue } = await import("./trustAppeals.server");
    return listingReviewQueue(context.userId);
  });

export const decideListingReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ checkId: z.string().uuid(), approve: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { decideListingReview } = await import("./trustAppeals.server");
    return decideListingReview(context.userId, data.checkId, data.approve);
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
    const { appealsQueue } = await import("./trustAppeals.server");
    return appealsQueue(context.userId);
  });

export const decideAppealFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ appealId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().min(5).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { decideAppeal } = await import("./trustAppeals.server");
    return decideAppeal(context.userId, data.appealId, data.approve, data.note);
  });
