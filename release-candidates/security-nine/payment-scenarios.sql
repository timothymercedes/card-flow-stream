\set ON_ERROR_STOP on
INSERT INTO public.review_payment_sources VALUES
 ('80000000-0000-0000-0000-000000000001','seller_offer','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',2500,125,'open'),
 ('80000000-0000-0000-0000-000000000002','buyer_counter','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',3000,150,'open'),
 ('80000000-0000-0000-0000-000000000003','auction','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',4000,200,'open'),
 ('80000000-0000-0000-0000-000000000004','auction','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',2500,9999,'open');
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN
  PERFORM public.review_reserve_purchase('auction','80000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002');
  RAISE EXCEPTION 'member called service-only reserve';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.review_settle_verified('forged',gen_random_uuid(),'pi_fake',gen_random_uuid(),gen_random_uuid(),'auction',1,'usd',false);
  RAISE EXCEPTION 'member called service-only settlement';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ DECLARE s public.review_payment_sources; p uuid; first_id uuid; duplicate boolean;
BEGIN
 FOR s IN SELECT * FROM public.review_payment_sources WHERE commission_cents < amount_cents LOOP
  p:=public.review_reserve_purchase(s.kind,s.id,CASE WHEN s.kind='seller_offer' THEN s.seller_id ELSE s.buyer_id END);
  first_id:=public.review_reserve_purchase(s.kind,s.id,CASE WHEN s.kind='seller_offer' THEN s.seller_id ELSE s.buyer_id END);
  IF p<>first_id THEN RAISE EXCEPTION 'retry created another pending purchase'; END IF;
  PERFORM public.review_bind_purchase(p,'pi_'||s.id);
  IF (SELECT state FROM public.review_payment_purchases WHERE id=p)<>'pending' THEN RAISE EXCEPTION 'request marked paid before signed notification'; END IF;
  BEGIN
   PERFORM public.review_settle_verified('wrong-amount-'||s.id,p,'pi_'||s.id,s.buyer_id,s.seller_id,s.kind,1,'usd',false);
   RAISE EXCEPTION 'wrong amount was accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Payment identity or amount mismatch' THEN RAISE; END IF; END;
  BEGIN
   PERFORM public.review_settle_verified('live-'||s.id,p,'pi_'||s.id,s.buyer_id,s.seller_id,s.kind,s.amount_cents,'usd',true);
   RAISE EXCEPTION 'live event was accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Invalid test notification' THEN RAISE; END IF; END;
  duplicate:=public.review_settle_verified('event-'||s.id,p,'pi_'||s.id,s.buyer_id,s.seller_id,s.kind,s.amount_cents,'usd',false);
  IF duplicate THEN RAISE EXCEPTION 'first event marked duplicate'; END IF;
  IF NOT public.review_settle_verified('event-'||s.id,p,'pi_'||s.id,s.buyer_id,s.seller_id,s.kind,s.amount_cents,'usd',false) THEN RAISE EXCEPTION 'retry not deduplicated'; END IF;
  IF (SELECT count(*) FROM public.review_payment_ledger WHERE purchase_id=p)<>1 THEN RAISE EXCEPTION 'duplicate accounting'; END IF;
  IF (SELECT state FROM public.review_payment_sources WHERE id=s.id)<>'sold' THEN RAISE EXCEPTION 'inventory not settled'; END IF;
 END LOOP;
END $$;
-- Required-ledger failure rolls back paid, sold and dedupe marker together.
DO $$ DECLARE p uuid;
BEGIN
 p:=public.review_reserve_purchase('auction','80000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000002');
 PERFORM public.review_bind_purchase(p,'pi_ledger_fail');
 BEGIN
  PERFORM public.review_settle_verified('event-ledger-fail',p,'pi_ledger_fail','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','auction',2500,'usd',false);
  RAISE EXCEPTION 'ledger failure did not block settlement';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT state FROM public.review_payment_purchases WHERE id=p)<>'pending' OR (SELECT state FROM public.review_payment_sources WHERE id='80000000-0000-0000-0000-000000000004')<>'open' OR EXISTS(SELECT 1 FROM public.review_payment_events WHERE id='event-ledger-fail') THEN RAISE EXCEPTION 'partial settlement escaped rollback'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS: all three request kinds remain pending; test-only verified settlement, exact totals, retry dedupe and ledger rollback' AS result;