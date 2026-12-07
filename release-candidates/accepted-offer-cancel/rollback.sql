-- Undo: remove the function; restore the old rule only when no offer uses the new outcomes.
DROP FUNCTION IF EXISTS public.release_accepted_offer(uuid, uuid, text, text);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.offers WHERE status IN ('cancelled','expired')) THEN
    RAISE NOTICE 'Offers already use cancelled/expired; the wider rule is kept so their history stays valid.';
  ELSE
    ALTER TABLE public.offers ADD CONSTRAINT offers_status_check CHECK (status = ANY (ARRAY['pending','accepted','rejected']));
    ALTER TABLE public.offers DROP CONSTRAINT offers_status_check_v2;
  END IF;
END $$;
