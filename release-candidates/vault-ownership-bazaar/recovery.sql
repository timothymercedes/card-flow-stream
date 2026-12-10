-- PRODUCTION SWITCH-OFF: keeps every order, Vault item, acquisition and restriction.
ALTER TABLE public.bazaar_orders DISABLE TRIGGER zzzz_bazaar_order_vault_ownership;
REVOKE EXECUTE ON FUNCTION public.bazaar_vault_ownership_repair(uuid) FROM service_role;
