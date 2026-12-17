ALTER TABLE public.smart_scan_shipments ADD COLUMN IF NOT EXISTS package_photo jsonb;
COMMENT ON COLUMN public.smart_scan_shipments.package_photo IS 'Private whole-package original and label-masked buyer copy. Existing label evidence is retained; no order or payment transition.';
CREATE OR REPLACE FUNCTION public.smart_scan_attach_package_photo(_id uuid, _actor uuid, _photo jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.smart_scan_shipments;
BEGIN
 SELECT * INTO s FROM public.smart_scan_shipments WHERE id=_id;
 IF s.id IS NULL OR s.seller_id IS DISTINCT FROM _actor OR s.status <> 'verified' THEN RAISE EXCEPTION 'unauthorized_shipment'; END IF;
 IF s.package_photo IS NOT NULL THEN RETURN false; END IF;
 -- Order writers (carrier updates and label replacement) lock orders first; follow that order.
 PERFORM o.id FROM public.orders o JOIN public.smart_scan_orders l ON l.order_id=o.id WHERE l.shipment_id=_id ORDER BY o.id FOR UPDATE OF o;
 SELECT * INTO s FROM public.smart_scan_shipments WHERE id=_id FOR UPDATE;
 IF s.seller_id IS DISTINCT FROM _actor OR s.status <> 'verified' THEN RAISE EXCEPTION 'unauthorized_shipment'; END IF;
 IF s.package_photo IS NOT NULL THEN RETURN false; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.smart_scan_orders WHERE shipment_id=_id) OR EXISTS (
 SELECT 1 FROM public.smart_scan_orders l JOIN public.orders o ON o.id=l.order_id WHERE l.shipment_id=_id AND
 (o.seller_id IS DISTINCT FROM _actor OR o.payment_status <> 'paid' OR o.status IN ('cancelled','refunded') OR (s.capture_mode='tracked' AND o.tracking_number IS DISTINCT FROM s.tracking_number) OR lower(coalesce(o.label_refund_status,'')) NOT IN ('','error','failed') OR o.first_scan_at IS NOT NULL OR o.carrier_delivered_at IS NOT NULL)) THEN RAISE EXCEPTION 'already_in_carrier_custody_or_closed'; END IF;
 IF jsonb_typeof(_photo) IS DISTINCT FROM 'object' OR coalesce(_photo->>'uploadId','') !~ '^[0-9a-f-]{36}$' OR _photo->>'originalPath' IS DISTINCT FROM s.seller_id::text || '/' || _id::text || '/package/' || (_photo->>'uploadId') || '/original-' || (_photo->>'originalSha256') || '.jpg'
 OR _photo->>'buyerPath' IS DISTINCT FROM s.seller_id::text || '/' || _id::text || '/package/' || (_photo->>'uploadId') || '/buyer-' || (_photo->>'buyerSha256') || '.jpg'
 OR coalesce(_photo->>'originalSha256','') !~ '^[0-9a-f]{64}$' OR coalesce(_photo->>'buyerSha256','') !~ '^[0-9a-f]{64}$'
 OR _photo->>'originalSha256' = _photo->>'buyerSha256' OR _photo->>'privacyConfirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'invalid_package_photo'; END IF;
 UPDATE public.smart_scan_shipments SET package_photo=_photo || jsonb_build_object('savedAt',now()) WHERE id=_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.smart_scan_attach_package_photo(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.smart_scan_attach_package_photo(uuid,uuid,jsonb) TO service_role;
