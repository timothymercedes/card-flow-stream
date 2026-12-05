-- CANDIDATE, NOT APPLIED. Needs the owner's explicit approval (shared live database).
-- Safe to run twice. Undo with rollback.sql.

-- ===== 1. Graded certificates: only the server writes, and ownership can never move =====
-- Live state read Dec 5 2026: anon and authenticated held SELECT/INSERT/UPDATE/DELETE and the table had 0 rows.
REVOKE ALL ON public.graded_cards FROM anon;
REVOKE INSERT, UPDATE ON public.graded_cards FROM authenticated;
DROP POLICY IF EXISTS "graded cards owner insert" ON public.graded_cards;
DROP POLICY IF EXISTS "graded cards owner update" ON public.graded_cards;

CREATE OR REPLACE FUNCTION public.graded_cards_ownership_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  -- Applies to every caller, the server included: there is no ownership-transfer process yet,
  -- so a registered certificate keeps its owner until one is separately approved.
  IF TG_OP = 'UPDATE' AND (NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.grader IS DISTINCT FROM OLD.grader OR NEW.cert_number IS DISTINCT FROM OLD.cert_number) THEN
    RAISE EXCEPTION 'A registered certificate cannot be reassigned' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vault_cards c WHERE c.id = NEW.vault_card_id AND c.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'A certificate can only be attached to its owner''s own card' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.graded_cards_ownership_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS graded_cards_ownership_guard ON public.graded_cards;
CREATE TRIGGER graded_cards_ownership_guard BEFORE INSERT OR UPDATE ON public.graded_cards
  FOR EACH ROW EXECUTE FUNCTION public.graded_cards_ownership_guard();
