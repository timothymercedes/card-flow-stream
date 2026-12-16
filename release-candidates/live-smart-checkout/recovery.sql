-- Switch off without removing records: bidding and charging return to the earlier path at once.
UPDATE public.live_checkout_settings SET enabled = false, updated_at = now() WHERE id;
