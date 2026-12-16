-- Owner decision Dec 15 2026: the PB Hub launch switch starts CLOSED. PB Hub products are hidden from shoppers and
-- purchases are refused until the Owner opens it with the personal code. No PB Hub product or order is removed.
UPDATE public.pb_hub_launch SET enabled = false, phase2_ready = false, changed_at = now() WHERE id;
