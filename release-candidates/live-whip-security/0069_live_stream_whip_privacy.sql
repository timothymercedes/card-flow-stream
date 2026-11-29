-- SUPERSEDED / UNAPPLIED / DO NOT REGISTER OR EXECUTE.
-- Use 0069A_private_whip_backfill.sql, separately approved application rollout,
-- then 0069B_public_whip_retirement.sql. Each production action needs approval.
-- This obsolete combined proposal deliberately refuses execution.
DO $$ BEGIN
  RAISE EXCEPTION 'Obsolete combined WHIP candidate; review ordered phases A and B';
END $$;
