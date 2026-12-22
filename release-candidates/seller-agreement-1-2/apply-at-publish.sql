-- Seller agreements version 1.2 (selling fee by the seven seller tiers; Owner, Dec 22 2026). PREPARED, NOT RUN.
-- Run only at the moment version 1.2 is published: the live website asks for the version its own code names, so
-- running this earlier would make sellers accept 1.1 again and miss 1.2.
-- Same step as migration 0263 used for 1.1, and it relies on the checks 0263 already put in place: until a seller
-- accepts, new purchases, bids and offers on their Marketplace listings are paused and they cannot publish a listing
-- or start a sale show. Existing orders, accepted offers, won auctions, withdrawals and support are not affected, no
-- listing is changed, and accepting 1.2 (accept_seller_agreement) lifts the pause at once. Safe to run again.
DO $$
DECLARE r record;
  _body constant text := 'The Seller Agreement was updated: your selling fee is now set by seven seller tiers, from 8% down to 3% by your delivered sales of the last 30 days, in place of the weekly commission. Fees on sales you already made do not change. New purchases, bids and offers on your listings are paused until you accept it. Open Sales & Wallet, choose Review and accept, and your listings return to sale right away. Your listings, orders and withdrawals are not changed.';
BEGIN
  UPDATE public.profiles SET seller_agreement_review_required = true
   WHERE seller_agreement_accepted_at IS NOT NULL
     AND seller_agreement_version IS DISTINCT FROM '1.2'
     AND seller_agreement_review_required IS NOT TRUE;
  FOR r IN
    SELECT p.id FROM public.profiles p
     WHERE p.seller_agreement_accepted_at IS NOT NULL AND p.seller_agreement_version IS DISTINCT FROM '1.2'
       AND p.seller_agreement_review_required IS TRUE
       AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = p.id AND n.type = 'seller_agreement_reaccept' AND n.body = _body)
  LOOP
    BEGIN INSERT INTO public.notifications (user_id, type, body, link) VALUES (r.id, 'seller_agreement_reaccept', _body, '/payouts');
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'agreement notice not sent for %: %', r.id, SQLERRM; END;
  END LOOP;
END $$;
