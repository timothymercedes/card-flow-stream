ALTER TABLE public.bazaar_orders ENABLE TRIGGER zzzz_bazaar_order_vault_ownership;
GRANT EXECUTE ON FUNCTION public.bazaar_vault_ownership_repair(uuid) TO service_role;
