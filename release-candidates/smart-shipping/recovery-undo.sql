grant select on public.seller_shipping_profiles to authenticated;
grant all on public.seller_shipping_profiles to service_role;
grant select, insert on public.shipping_ledger to service_role;
