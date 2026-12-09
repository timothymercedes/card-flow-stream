-- PullBid Arena retirement (Phase 2, requirement 19). Presentation is already retired in the app; this closes
-- the database side so no browser can create, change or remove Arena records. Reading stays exactly as it is,
-- so each member's history remains visible. No row, table, rule, policy or function is removed or altered.
BEGIN;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  public.arena_badges, public.arena_battles, public.arena_companions, public.arena_daily_claims,
  public.arena_feed_comments, public.arena_feed_likes, public.arena_feed_posts, public.arena_mission_claims,
  public.arena_seasons, public.arena_set_rewards, public.arena_user_cosmetics
FROM PUBLIC, anon, authenticated;
COMMIT;
