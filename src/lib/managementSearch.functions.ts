import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { managementSearch, memberForAction } from "./managementSearch.server";

/** Management Center search: staff only, behind the personal staff code; results follow the staff member's role. */
export const managementSearchFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(100) }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return managementSearch(context.userId, data.q); });

/** The account a restriction is about to be entered for. Reading it changes nothing. */
export const getMemberForActionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ memberId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return memberForAction(context.userId, data.memberId); });
