-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- EMERGENCY SECURITY PATCH, part 9 of 10: Live sale receipts. Independent of the other parts.
--
-- What is open on the live site today (read-only check, Dec 8 2026): "Sellers create receipts" lets a seller's
-- browser create a Live sale receipt for any item name and any amount, addressed to any member who has ever
-- ordered from them, with no sale behind it. Real receipts are written by the auction settlement step
-- (finalize_auction_round) inside the database; no screen writes one from a browser.
-- The order itself was checked at the same time and is already locked for browsers by the existing rule
-- orders_restrict_client_update: winning amount, shipping, tax, charged total, commission, payout, payment
-- status, buyer, seller and payment references all refuse a browser change (proved again in the rehearsal).
--
-- After this: no browser can create, change or remove a receipt. Settlement and the trusted server role are
-- unaffected. A receipt is therefore always the record of a sale the database settled; a correction is a new
-- entry written by the server, with the original left in place.
CREATE OR REPLACE FUNCTION public.receipts_browser_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'Receipts are written by PullBid Live after a verified sale and cannot be created, changed or removed here' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.receipts_browser_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_receipts_browser_guard ON public.receipts;
CREATE TRIGGER a_receipts_browser_guard BEFORE INSERT OR UPDATE OR DELETE ON public.receipts FOR EACH ROW EXECUTE FUNCTION public.receipts_browser_guard();
