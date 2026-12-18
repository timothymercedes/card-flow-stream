/**
 * Account deletion steps (server only). The caller passes the privileged client so
 * the order of operations can be tested without a database.
 *
 *   0. Refuse while the user hosts a show that is still live or paused (deleting a
 *      seller removes their shows and bid history).
 *   1. Release bidder references through the database routine, which refuses while
 *      the user is the high bidder of an unsettled round.
 *   2. Delete the sign-in user (cascades the profile and all CASCADE tables). The
 *      database refuses this while a show still has an unsettled winning bidder.
 *   3. Only after the account is really gone: best-effort purge of user-scoped rows
 *      that do not cascade. A refused deletion therefore removes nothing.
 */

// Tables that carry a `user_id` column but do NOT cascade from the sign-in user.
// The list is unchanged from the previous implementation; narrowing it is a
// retention-policy decision for the owner. Communication settings, reactions and privacy choices were added
// with the messaging update; message_evidence is deliberately NOT listed (kept for safety and dispute reviews
// until its retention date).
export const USER_SCOPED_TABLES = [
  "account_holds",
  "balance_audit_log",
  "beta_feedback",
  "buyer_restrictions",
  "buyer_risk_signals",
  "cart_items",
  "fraud_flags",
  "dm_conversation_settings",
  "giveaway_entries",
  "hold_recoveries",
  "legal_acceptances",
  "live_bid_blocks",
  "live_stream_presence",
  "member_activity_sessions",
  "member_activity_settings",
  "message_reactions",
  "notifications",
  "obs_profiles",
  "offer_abuse_events",
  "payout_locks",
  "payout_requests",
  "perf_metrics",
  "policy_acceptances",
  "post_comments",
  "post_edits",
  "post_reactions",
  "push_subscriptions",
  "scan_history",
  "seller_offer_risk",
  "seller_trust",
  "shipping_adjustments",
  "shop_name_history",
  "show_bookmarks",
  "stories",
  "story_reactions",
  "stream_cohost_tracks",
  "stream_collab_participants",
  "stream_mod_messages",
  "support_tickets",
  "tutorial_progress",
  "user_combo_streaks",
  "user_messaging_prefs",
  "user_roles",
  "user_suspensions",
  "user_ui_prefs",
  "username_history",
  "vault_settings",
  "webauthn_credentials",
] as const;

type DbError = { code?: string; message?: string } | null;
type Result<T> = PromiseLike<{ data: T; error: DbError }>;

/** The few privileged-client calls deletion needs. */
export interface AccountDeletionDb {
  openShows(userId: string): Result<{ id: string }[] | null>;
  releaseBidder(userId: string): Result<{ ok?: boolean } | null>;
  deleteAuthUser(userId: string): PromiseLike<{ error: DbError }>;
  purge(table: string, userId: string): PromiseLike<{ error: DbError }>;
}

export type AccountDeletionOutcome =
  | { success: true }
  | {
      success: false;
      reason: "open_show" | "unsettled_high_bid" | "check_failed" | "delete_failed";
      error: string;
    };

export async function runAccountDeletion(
  db: AccountDeletionDb,
  userId: string,
): Promise<AccountDeletionOutcome> {
  // 0) Sellers: a show that is still live or paused must be ended first.
  const shows = await db.openShows(userId);
  if (shows.error || !shows.data) {
    console.error("[deleteMyAccount] open show check failed", shows.error?.code);
    return {
      success: false,
      reason: "check_failed",
      error: "We couldn't check your live shows. Please try again in a minute.",
    };
  }
  if (shows.data.length) {
    return {
      success: false,
      reason: "open_show",
      error:
        "You have a show that hasn't ended. Settle any running auction, end the show, then delete your account.",
    };
  }

  // 1) Bidder references. Refused while this account holds the high bid of an
  //    unsettled round; nothing has been removed at this point.
  const release = await db.releaseBidder(userId);
  if (release.error) {
    console.error("[deleteMyAccount] bidder release failed", release.error.code);
    return {
      success: false,
      reason: "check_failed",
      error: "We couldn't check your open auctions. Please try again in a minute.",
    };
  }
  if (release.data?.ok !== true) {
    return {
      success: false,
      reason: "unsettled_high_bid",
      error:
        "You're the high bidder in a live auction that hasn't finished yet. Your account can be deleted as soon as that round is settled.",
    };
  }

  // 2) Delete the sign-in user. If a bid or a show appeared since the checks, the
  //    database refuses and the account is left exactly as it was.
  const removed = await db.deleteAuthUser(userId);
  if (removed.error) {
    console.error("[deleteMyAccount] auth deleteUser failed", removed.error.code);
    return {
      success: false,
      reason: "delete_failed",
      error:
        "We couldn't delete your account right now. Nothing was removed. If you are in a live auction, wait until it is settled and try again, or contact support.",
    };
  }

  // 3) Best-effort purge of user-scoped, non-cascading tables.
  const purgeErrors: string[] = [];
  for (const table of USER_SCOPED_TABLES) {
    try {
      const { error } = await db.purge(table, userId);
      if (error) purgeErrors.push(`${table}: ${error.code ?? "error"}`);
    } catch {
      purgeErrors.push(`${table}: unknown`);
    }
  }
  if (purgeErrors.length) console.warn("[deleteMyAccount] purge warnings", purgeErrors);

  return { success: true };
}
