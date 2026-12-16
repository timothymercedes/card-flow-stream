import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { earlyMemberDirectory } from "./earlyMembers.server";

/** Owner only, behind the personal staff code: the read-only recipient directory and assignment history. */
export const getEarlyMemberDirectoryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await assertStaffCodeUnlocked(context.supabase); return earlyMemberDirectory(context.userId); });
