-- Switch off PB Bazaar staff refunds and shipped/delivered marking. Keeps every refund and shipment record.
REVOKE EXECUTE ON FUNCTION public.bazaar_refund_begin(uuid, integer, text, uuid, boolean), public.bazaar_mark_shipped(uuid, uuid, text, text), public.bazaar_mark_delivered(uuid, uuid) FROM service_role;
