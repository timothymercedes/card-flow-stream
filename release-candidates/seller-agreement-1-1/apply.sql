-- Seller agreements version 1.1 (Owner decision, Dec 18 2026 03:35 UTC). Run when version 1.1 is published.
-- Sellers who accepted an earlier version must accept 1.1 before publishing a listing or starting a sale show;
-- the existing database checks already refuse both while a review is required. Nothing else is touched:
-- no seller status, no identity verification, no order, no payout, and no earlier acceptance record.
-- Accepting 1.1 (accept_seller_agreement) clears the requirement, once. Undo: rollback.sql.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    UPDATE public.profiles SET seller_agreement_review_required = true
     WHERE seller_agreement_accepted_at IS NOT NULL
       AND seller_agreement_version IS DISTINCT FROM '1.1'
       AND seller_agreement_review_required IS NOT TRUE
    RETURNING id
  LOOP
    BEGIN PERFORM public.notify_user(_user_id => r.id, _type => 'seller_agreement_reaccept', _category => 'account',
      _body => 'The Seller Agreement was updated: you can now withdraw 100% of eligible earnings after delivery. Please accept the updated agreement before your next sale. Your orders and withdrawals are not affected.',
      _link => '/sell');
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'agreement notice not sent for %: %', r.id, SQLERRM; END;
  END LOOP;
END $$;
