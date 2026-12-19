-- Production switch-off. Keeps every table and every record. No new charge is recorded and nothing more is kept from
-- earnings; amounts already kept stay on record and can still be given back by a review.
update public.seller_postage_settings set enabled = false, updated_at = now();
revoke execute on function public.seller_postage_charge(uuid, text, text, integer, integer, integer, integer, text, text), public.seller_postage_collect(uuid, text), public.set_seller_postage_settings(uuid, boolean, integer, text) from service_role;
