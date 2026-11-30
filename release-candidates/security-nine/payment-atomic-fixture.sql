-- ISOLATED PROTOTYPE ONLY. These review_* tables are never application migrations or shared records.
-- Production adapters must use existing fee calculation/allocation and the approved division-specific settlement engine.
CREATE TABLE public.review_payment_sources (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('seller_offer','buyer_counter','auction')),
  buyer_id uuid NOT NULL, seller_id uuid NOT NULL, amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  commission_cents bigint NOT NULL CHECK (commission_cents >= 0), state text NOT NULL DEFAULT 'open'
);
GRANT ALL ON public.review_payment_sources TO service_role;
ALTER TABLE public.review_payment_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_sources_service ON public.review_payment_sources TO service_role USING (current_user='service_role') WITH CHECK (current_user='service_role');
CREATE TABLE public.review_payment_purchases (
  id uuid PRIMARY KEY, source_id uuid NOT NULL UNIQUE REFERENCES public.review_payment_sources(id),
  kind text NOT NULL, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, amount_cents bigint NOT NULL,
  commission_cents bigint NOT NULL, environment text NOT NULL DEFAULT 'test' CHECK (environment='test'),
  state text NOT NULL DEFAULT 'pending', intent_id text UNIQUE
);
GRANT ALL ON public.review_payment_purchases TO service_role;
ALTER TABLE public.review_payment_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_purchases_service ON public.review_payment_purchases TO service_role USING (current_user='service_role') WITH CHECK (current_user='service_role');
CREATE TABLE public.review_payment_events (id text PRIMARY KEY, purchase_id uuid NOT NULL REFERENCES public.review_payment_purchases(id), intent_id text NOT NULL, amount_cents bigint NOT NULL);
GRANT ALL ON public.review_payment_events TO service_role;
ALTER TABLE public.review_payment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_events_service ON public.review_payment_events TO service_role USING (current_user='service_role') WITH CHECK (current_user='service_role');
CREATE TABLE public.review_payment_ledger (
  purchase_id uuid PRIMARY KEY REFERENCES public.review_payment_purchases(id), amount_cents bigint NOT NULL,
  commission_cents bigint NOT NULL, seller_cents bigint NOT NULL,
  CHECK (commission_cents >= 0 AND seller_cents >= 0 AND commission_cents + seller_cents = amount_cents)
);
GRANT ALL ON public.review_payment_ledger TO service_role;
ALTER TABLE public.review_payment_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY review_ledger_service ON public.review_payment_ledger TO service_role USING (current_user='service_role') WITH CHECK (current_user='service_role');

CREATE FUNCTION public.review_reserve_purchase(_kind text, _source uuid, _caller uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE s public.review_payment_sources; p public.review_payment_purchases; new_id uuid;
BEGIN
  SELECT * INTO s FROM public.review_payment_sources WHERE id=_source FOR UPDATE;
  IF NOT FOUND OR s.kind IS DISTINCT FROM _kind OR (CASE WHEN _kind='seller_offer' THEN s.seller_id ELSE s.buyer_id END) IS DISTINCT FROM _caller THEN RAISE EXCEPTION 'Not your purchase' USING ERRCODE='42501'; END IF;
  IF s.state<>'open' THEN RAISE EXCEPTION 'Closed source remains unchanged'; END IF;
  SELECT * INTO p FROM public.review_payment_purchases WHERE source_id=_source FOR UPDATE;
  IF FOUND THEN
    IF p.state<>'pending' THEN RAISE EXCEPTION 'Settled purchase remains unchanged'; END IF;
    RETURN p.id;
  END IF;
  new_id:=gen_random_uuid();
  INSERT INTO public.review_payment_purchases(id,source_id,kind,buyer_id,seller_id,amount_cents,commission_cents)
    VALUES(new_id,s.id,s.kind,s.buyer_id,s.seller_id,s.amount_cents,s.commission_cents);
  RETURN new_id;
END
$fn$;
REVOKE ALL ON FUNCTION public.review_reserve_purchase(text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_reserve_purchase(text,uuid,uuid) TO service_role;

CREATE FUNCTION public.review_bind_purchase(_purchase uuid,_intent text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE p public.review_payment_purchases;
BEGIN
  SELECT * INTO p FROM public.review_payment_purchases WHERE id=_purchase FOR UPDATE;
  IF NOT FOUND OR p.state<>'pending' OR _intent IS NULL OR length(trim(_intent))<3 THEN RAISE EXCEPTION 'Invalid pending purchase'; END IF;
  IF p.intent_id IS NOT NULL AND p.intent_id<>_intent THEN RAISE EXCEPTION 'Intent cannot be replaced'; END IF;
  UPDATE public.review_payment_purchases SET intent_id=_intent WHERE id=_purchase;
END
$fn$;
REVOKE ALL ON FUNCTION public.review_bind_purchase(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_bind_purchase(uuid,text) TO service_role;

CREATE FUNCTION public.review_settle_verified(_event text,_purchase uuid,_intent text,_buyer uuid,_seller uuid,_kind text,_amount bigint,_currency text,_livemode boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE p public.review_payment_purchases; s public.review_payment_sources; e public.review_payment_events; source_id uuid;
BEGIN
  IF _livemode IS DISTINCT FROM false OR _currency IS DISTINCT FROM 'usd' OR _event IS NULL OR length(_event)<3 THEN RAISE EXCEPTION 'Invalid test notification'; END IF;
  SELECT rp.source_id INTO source_id FROM public.review_payment_purchases rp WHERE rp.id=_purchase;
  SELECT * INTO s FROM public.review_payment_sources WHERE id=source_id FOR UPDATE;
  SELECT * INTO p FROM public.review_payment_purchases WHERE id=_purchase FOR UPDATE;
  IF NOT FOUND OR p.environment<>'test' OR p.intent_id IS DISTINCT FROM _intent
    OR p.buyer_id IS DISTINCT FROM _buyer OR p.seller_id IS DISTINCT FROM _seller
    OR p.kind IS DISTINCT FROM _kind OR p.amount_cents IS DISTINCT FROM _amount THEN RAISE EXCEPTION 'Payment identity or amount mismatch'; END IF;
  SELECT * INTO e FROM public.review_payment_events WHERE id=_event;
  IF FOUND THEN
    IF e.purchase_id<>_purchase OR e.intent_id<>_intent OR e.amount_cents<>_amount THEN RAISE EXCEPTION 'Event identity mismatch'; END IF;
    RETURN true;
  END IF;
  IF p.state='paid' THEN RETURN true; END IF;
  IF p.state<>'pending' OR s.state<>'open' THEN RAISE EXCEPTION 'Closed or refunded purchase remains unchanged'; END IF;
  -- All required accounting and payment/inventory changes share this transaction.
  INSERT INTO public.review_payment_ledger VALUES(p.id,p.amount_cents,p.commission_cents,p.amount_cents-p.commission_cents);
  UPDATE public.review_payment_purchases SET state='paid' WHERE id=p.id;
  UPDATE public.review_payment_sources SET state='sold' WHERE id=s.id;
  INSERT INTO public.review_payment_events VALUES(_event,p.id,_intent,_amount);
  RETURN false;
END
$fn$;
REVOKE ALL ON FUNCTION public.review_settle_verified(text,uuid,text,uuid,uuid,text,bigint,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_settle_verified(text,uuid,text,uuid,uuid,text,bigint,text,boolean) TO service_role;