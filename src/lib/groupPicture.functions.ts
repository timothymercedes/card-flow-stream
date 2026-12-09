import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { setGroupPicture } from "./groupPicture.server";

/** Sets (or, with no path, removes) a group's picture. Only its owner and administrators may. */
export const setGroupPictureFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ groupId: z.string().uuid(), path: z.string().min(1).max(300).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    try { return await setGroupPicture(context.userId, data.groupId, data.path); }
    catch (e) { console.error("group picture failed", (e as Error)?.message); return { ok: false as const, reason: "error" as const }; }
  });
