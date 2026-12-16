-- The withdrawable-balance summary is read only by the server on a seller's behalf. Browsers were already refused
-- (through a helper they may not run); the read right itself is now removed as well, so the refusal no longer
-- depends on that helper staying closed.
REVOKE ALL ON public.v_seller_available_balance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_seller_available_balance TO service_role;