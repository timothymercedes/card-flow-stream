-- Re-enables the Founder Program event hooks after recovery.sql. Settings stay off until the Owner switches each part on again.
ALTER TABLE public.orders ENABLE TRIGGER zzzzz_founder_order_event;
ALTER TABLE public.seller_commission_allocations ENABLE TRIGGER zz_founder_commission_event;
ALTER TABLE public.seller_commission_adjustments ENABLE TRIGGER zz_founder_commission_event;
