-- Switch-off: the name returns to "Card processing" for everyone; the setting line and its history stay.
CREATE OR REPLACE FUNCTION public.buyer_fee_label() RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$ SELECT 'card_processing'::text $$;
DROP FUNCTION IF EXISTS public.owner_set_buyer_fee_label(text, text);
