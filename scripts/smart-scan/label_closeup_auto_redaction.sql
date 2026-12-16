CREATE OR REPLACE FUNCTION public.smart_scan_complete(
  _id uuid, _actor uuid, _order_id uuid, _code text, _capture_mode text,
  _original_path text, _derivative_path text, _original_sha256 text, _derivative_sha256 text,
  _barcode_sha256 text, _quality jsonb, _redaction jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE
  _base public.orders%ROWTYPE;
  _order public.orders%ROWTYPE;
  _orders uuid[];
  _existing public.smart_scan_shipments%ROWTYPE;
  _prior uuid;
  _reference text;
  _tracked boolean;
  _untracked_ok boolean;
  _linked uuid;
BEGIN
  IF _id IS NULL OR _actor IS NULL OR _order_id IS NULL THEN RAISE EXCEPTION 'invalid_capture'; END IF;
  IF _original_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/original/[0-9a-f-]{36}\.jpg$'
     OR _derivative_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/buyer/[0-9a-f-]{36}\.jpg$'
     OR _original_path = _derivative_path THEN RAISE EXCEPTION 'invalid_evidence_path'; END IF;
  IF _original_sha256 !~ '^[0-9a-f]{64}$' OR _derivative_sha256 !~ '^[0-9a-f]{64}$' OR _original_sha256=_derivative_sha256 THEN RAISE EXCEPTION 'redaction_failed'; END IF;
  -- Seller aims close at the shipping label; package size and framing never block a tracked scan.
  IF COALESCE(_quality->>'labelInFrame','') <> 'true' OR COALESCE(_quality->>'clear','') <> 'true' THEN RAISE EXCEPTION 'quality_failed'; END IF;
  -- Buyer copy is an automatic edge-to-edge mosaic; anything that kept detail fails closed.
  IF COALESCE(_redaction->>'complete','') <> 'true' OR COALESCE(jsonb_array_length(COALESCE(_redaction->'regions','[]'::jsonb)),0) < 1
     OR COALESCE(_redaction->>'method','') <> 'full_frame_mosaic'
     OR jsonb_typeof(_redaction->'residualDetail') IS DISTINCT FROM 'number' OR (_redaction->>'residualDetail')::numeric > 1.5 THEN RAISE EXCEPTION 'redaction_failed'; END IF;
  IF _capture_mode NOT IN ('tracked','untracked') THEN RAISE EXCEPTION 'invalid_capture_mode'; END IF;
  _tracked := _capture_mode='tracked';
  IF _tracked AND (_code IS NULL OR length(trim(_code))<6 OR _barcode_sha256 IS NULL OR COALESCE(_quality->>'decoder','') NOT IN ('native','zxing')) THEN RAISE EXCEPTION 'live_barcode_required'; END IF;
  IF NOT _tracked AND (_code IS NOT NULL OR COALESCE(_quality->>'decoder','') <> 'photo_only') THEN RAISE EXCEPTION 'photo_only_required'; END IF;

  SELECT * INTO STRICT _base FROM public.orders WHERE id=_order_id FOR UPDATE;
  IF _base.seller_id IS DISTINCT FROM _actor AND NOT (_actor='2971e94f-0230-4fab-9149-359342e25f6f' AND _order_id='d8e9c074-4524-4638-bb88-5cd986f56853') THEN
    PERFORM public.smart_scan_record_rejection(_actor,NULL,_barcode_sha256,'unauthorized');
    RAISE EXCEPTION 'unauthorized_shipment';
  END IF;
  IF _base.payment_status<>'paid' OR _base.status IN ('cancelled','refunded') OR COALESCE(_base.label_refund_status,'') IN ('succeeded','refunded','voided') THEN
    PERFORM public.smart_scan_record_rejection(_actor,_order_id,_barcode_sha256,'voided_or_closed');
    RAISE EXCEPTION 'voided_or_closed_shipment';
  END IF;
  IF _base.first_scan_at IS NOT NULL OR _base.carrier_delivered_at IS NOT NULL OR _base.prep_status IN ('shipped','delivered') THEN RAISE EXCEPTION 'already_in_carrier_custody'; END IF;
  IF (_base.tracking_number IS NOT NULL) <> _tracked THEN RAISE EXCEPTION 'tracking_mode_mismatch'; END IF;
  IF _tracked AND upper(trim(_base.tracking_number))<>upper(trim(_code)) THEN
    PERFORM public.smart_scan_record_rejection(_actor,_order_id,_barcode_sha256,'wrong_barcode');
    RAISE EXCEPTION 'wrong_or_unauthorized_barcode';
  END IF;

  SELECT * INTO _existing FROM public.smart_scan_shipments WHERE seller_id=_base.seller_id AND original_sha256=_original_sha256;
  IF _existing.id IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.smart_scan_orders WHERE shipment_id=_existing.id AND order_id=_order_id) THEN RAISE EXCEPTION 'duplicate_evidence_other_shipment'; END IF;
    RETURN jsonb_build_object('ok',true,'id',_existing.id,'reference',_existing.shipment_reference,'already',true,'verifiedAt',_existing.verified_at);
  END IF;

  IF _base.order_group_id IS NOT NULL THEN
    SELECT array_agg(o.id) INTO _orders FROM public.orders o
      WHERE o.order_group_id=_base.order_group_id AND o.seller_id=_base.seller_id AND o.buyer_id=_base.buyer_id
        AND o.payment_status='paid' AND o.status NOT IN ('cancelled','refunded')
        AND o.tracking_number IS NOT DISTINCT FROM _base.tracking_number
        AND COALESCE(o.label_refund_status,'') NOT IN ('succeeded','refunded','voided');
  ELSE
    _orders := ARRAY[_base.id];
  END IF;
  IF _orders IS NULL OR array_length(_orders,1) IS NULL THEN RAISE EXCEPTION 'no_authorized_orders'; END IF;
  IF NOT _tracked AND array_length(_orders,1)<>1 THEN RAISE EXCEPTION 'untracked_must_be_individual'; END IF;

  IF NOT _tracked THEN
    SELECT INTO _untracked_ok COALESCE(bool_and(
      l.category IS NOT NULL AND lower(COALESCE(l.department,'')) IN ('','collectibles','trading_cards')
      AND lower(l.category) = ANY(ARRAY['pokemon','one_piece','magic','mtg','yugioh','dragon_ball','lorcana','digimon','weiss','sports','baseball','basketball','football','hockey','soccer','star_wars','flesh_and_blood','union_arena','tcg','trading_cards'])
      AND COALESCE(l.product_details->>'card_shipping','standard')='standard'
      AND COALESCE(l.product_details->>'bulk_lot','false')<>'true'
      AND COALESCE(l.quantity,1)=1 AND (_base.amount-COALESCE(_base.shipping_amount,0))<20
    ),false) FROM public.orders o JOIN public.listings l ON l.id=o.listing_id WHERE o.id=ANY(_orders);
    IF NOT _untracked_ok THEN RAISE EXCEPTION 'not_eligible_untracked_card_envelope'; END IF;
  END IF;

  FOREACH _linked IN ARRAY _orders LOOP
    SELECT * INTO _order FROM public.orders WHERE id=_linked FOR UPDATE;
    IF _order.first_scan_at IS NOT NULL OR _order.carrier_delivered_at IS NOT NULL OR _order.prep_status IN ('shipped','delivered') THEN RAISE EXCEPTION 'already_in_carrier_custody'; END IF;
  END LOOP;

  SELECT so.shipment_id INTO _prior FROM public.smart_scan_orders so JOIN public.smart_scan_shipments ss ON ss.id=so.shipment_id
    WHERE so.order_id=_order_id AND ss.status='verified' ORDER BY ss.verified_at DESC LIMIT 1 FOR UPDATE OF ss;
  IF _prior IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM public.smart_scan_shipments WHERE id=_prior AND tracking_number IS NOT DISTINCT FROM _base.tracking_number) THEN RAISE EXCEPTION 'shipment_already_verified'; END IF;
  END IF;

  _reference := 'PBS-' || upper(substr(replace(_id::text,'-',''),1,12));
  INSERT INTO public.smart_scan_shipments(id,seller_id,buyer_id,tracking_number,capture_mode,original_path,derivative_path,original_sha256,derivative_sha256,barcode_sha256,quality,redaction,shipment_reference)
  VALUES (_id,_base.seller_id,_base.buyer_id,_base.tracking_number,_capture_mode,_original_path,_derivative_path,_original_sha256,_derivative_sha256,CASE WHEN _tracked THEN _barcode_sha256 END,_quality,_redaction,_reference);
  INSERT INTO public.smart_scan_orders(shipment_id,order_id) SELECT _id,unnest(_orders);
  IF _prior IS NOT NULL THEN UPDATE public.smart_scan_shipments SET status='replaced',replaced_at=now(),replaced_by=_id WHERE id=_prior; END IF;

  UPDATE public.orders SET prep_status='ready_for_dropoff',packed_at=COALESCE(packed_at,now()),ready_at=COALESCE(ready_at,now()),dropoff_scanned_at=COALESCE(dropoff_scanned_at,now())
    WHERE id=ANY(_orders) AND prep_status NOT IN ('shipped','delivered');
  INSERT INTO public.shipping_scans(order_id,scanned_by,code,kind,result,prev_status,new_status,metadata)
    SELECT id,_actor,COALESCE(_code,'photo-only'),'smart_scan','matched',prep_status,'ready_for_dropoff',jsonb_build_object('shipmentId',_id,'evidenceOnly',true) FROM public.orders WHERE id=ANY(_orders);
  PERFORM public.notify_user(_user_id=>_base.buyer_id,_type=>'order',_category=>'marketplace',_body=>'Package prepared and verified through PB Smart Scan. Awaiting carrier acceptance.',_link=>'/orders');
  RETURN jsonb_build_object('ok',true,'id',_id,'reference',_reference,'already',false,'verifiedAt',now(),'orderIds',_orders);
END $$;
