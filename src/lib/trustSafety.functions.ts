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
