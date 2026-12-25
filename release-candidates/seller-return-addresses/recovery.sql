-- Production switch-off: keeps every saved address and shipment address record. Browsers lose read access, so the
-- app falls back to the single profile address; labels already bought are untouched.
REVOKE SELECT ON public.seller_return_addresses FROM authenticated;
REVOKE SELECT ON public.shipment_address_records FROM authenticated;
