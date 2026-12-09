-- PRODUCTION SWITCH-OFF: keeps every record. New purchases stop creating Vault items; items already created,
-- their restrictions and their history stay exactly as they are. Reverse with recovery-undo.sql.
ALTER TABLE public.orders DISABLE TRIGGER zzzz_order_vault_ownership;
