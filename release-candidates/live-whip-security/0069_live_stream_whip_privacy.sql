-- UNAPPLIED REVIEW CANDIDATE ONLY — NOT REGISTERED IN ANY MIGRATION JOURNAL.
-- Coordinates with application code that reads WHIP only from live_stream_credentials.
-- No secret values are logged. Public HLS/playback metadata remains unchanged.
BEGIN;

-- Fail closed: an active host session must be migrated with a separately reviewed zero-disruption plan.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.live_streams
    WHERE cf_whip_url IS NOT NULL AND COALESCE(is_demo, false) = false
      AND status IN ('live', 'paused')
  ) THEN
    RAISE EXCEPTION 'Active non-demo stream with WHIP requires a coordinated host-session cutover';
  END IF;
END $$;

ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS cf_whip_url text;
COMMENT ON COLUMN public.live_stream_credentials.cf_whip_url IS
  'Secret WHIP publish credential. Owner-bound reads only; never expose through public stream projections.';

-- Every historical public value must already have its credential row; never silently discard one.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.live_streams s
    LEFT JOIN public.live_stream_credentials c ON c.stream_id = s.id
    WHERE s.cf_whip_url IS NOT NULL AND c.stream_id IS NULL
  ) THEN
    RAISE EXCEPTION 'WHIP backfill stopped: a stream has no private credential row';
  END IF;
END $$;

UPDATE public.live_stream_credentials c
SET cf_whip_url = s.cf_whip_url
FROM public.live_streams s
WHERE s.id = c.stream_id
  AND s.cf_whip_url IS NOT NULL
  AND c.cf_whip_url IS DISTINCT FROM s.cf_whip_url;

-- Verify preservation and exact correspondence before removing the public source.
DO $$
DECLARE
  public_count integer;
  private_count integer;
BEGIN
  SELECT count(*) INTO public_count FROM public.live_streams WHERE cf_whip_url IS NOT NULL;
  SELECT count(*) INTO private_count
  FROM public.live_stream_credentials c
  JOIN public.live_streams s ON s.id = c.stream_id
  WHERE c.cf_whip_url IS NOT NULL;
  IF public_count <> private_count THEN
    RAISE EXCEPTION 'WHIP backfill count mismatch stopped the cutover';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.live_streams s
    JOIN public.live_stream_credentials c ON c.stream_id = s.id
    WHERE s.cf_whip_url IS DISTINCT FROM c.cf_whip_url
  ) THEN
    RAISE EXCEPTION 'WHIP backfill value mismatch stopped the cutover';
  END IF;
END $$;

-- Dropping the column is required while table-level SELECT grants remain.
-- A column-level REVOKE alone is not an effective deny in PostgreSQL.
ALTER TABLE public.live_streams DROP COLUMN cf_whip_url;

COMMIT;
