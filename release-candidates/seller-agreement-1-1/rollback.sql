-- Withdraws the 1.1 acceptance requirement from sellers who have not accepted 1.1 yet. Removes no record.
UPDATE public.profiles SET seller_agreement_review_required = false
 WHERE seller_agreement_review_required IS TRUE AND seller_agreement_accepted_at IS NOT NULL AND seller_agreement_version IS DISTINCT FROM '1.1';
