-- Undo: members can read the two columns from their own orders again, exactly as before. Changes no row.
GRANT SELECT (label_cost_cents, shipping_margin_cents) ON public.orders TO authenticated;
