import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * In-app account deletion (App Store Guideline 5.1.1(v) compliance).
 *
 * Permanently deletes the signed-in user's account and personal data. The steps
 * and their order live in accountDeletion.server.ts: a deletion is refused, with
 * nothing removed, while the user hosts an open show or holds the high bid of an
 * auction round that has not been settled.
 */

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        // The user must type DELETE to confirm.
        confirm: z.literal("DELETE"),
      })
      .parse(input),
  )
  .handler(async ({ context }) => {
    const userId = context.userId;
    if (!userId) {
      return { success: false as const, error: "Not authenticated." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runAccountDeletion } = await import("./accountDeletion.server");
    const outcome = await runAccountDeletion(
      {
        openShows: (id) =>
          supabaseAdmin
            .from("live_streams")
            .select("id")
            .eq("seller_id", id)
            .in("status", ["live", "paused"])
            .limit(1),
        releaseBidder: (id) =>
          (supabaseAdmin.rpc as any)("account_deletion_release_bidder", { _user_id: id }),
        deleteAuthUser: (id) => supabaseAdmin.auth.admin.deleteUser(id),
        purge: (table, id) => supabaseAdmin.from(table as any).delete().eq("user_id", id),
      },
      userId,
    );
    if (!outcome.success) return { success: false as const, error: outcome.error };
    return { success: true as const };
  });
