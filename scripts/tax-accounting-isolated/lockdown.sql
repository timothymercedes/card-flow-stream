CREATE OR REPLACE FUNCTION public.log_platform_revenue(_kind platform_revenue_kind, _amount_cents bigint, _seller_id uuid DEFAULT NULL::uuid, _buyer_id uuid DEFAULT NULL::uuid, _order_id uuid DEFAULT NULL::uuid, _stripe_pi text DEFAULT NULL::text, _stripe_charge text DEFAULT NULL::text, _stripe_event text DEFAULT NULL::text, _notes text DEFAULT NULL::text, _meta jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _id UUID;
BEGIN
  IF _stripe_event IS NOT NULL THEN
    SELECT id INTO _id FROM public.platform_revenue WHERE stripe_event_id = _stripe_event;
    IF _id IS NOT NULL THEN RETURN _id; END IF;
  END IF;
  INSERT INTO public.platform_revenue (kind, amount_cents, seller_id, buyer_id, order_id, stripe_payment_intent_id, stripe_charge_id, stripe_event_id, notes, meta)
  VALUES (_kind, _amount_cents, _seller_id, _buyer_id, _order_id, _stripe_pi, _stripe_charge, _stripe_event, _notes, COALESCE(_meta, '{}'::jsonb))
  RETURNING id INTO _id;
  RETURN _id;
END $function$;
GRANT EXECUTE ON FUNCTION public.log_platform_revenue(platform_revenue_kind, bigint, uuid, uuid, uuid, text, text, text, text, jsonb) TO PUBLIC, anon, authenticated, service_role;
BEGIN;
SET LOCAL ROLE anon;
SELECT t('L0 TODAY a signed-out visitor can add a fake earnings entry', log_platform_revenue('marketplace_commission', 999999) IS NOT NULL);
ROLLBACK;
\i release-candidates/tax-accounting-separation/ledger-write-lockdown.sql
SET ROLE anon;
SELECT t('L1 after lockdown a signed-out visitor is refused', denied($$SELECT log_platform_revenue('marketplace_commission', 999999)$$, 'permission denied'));
RESET ROLE; SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('L2 after lockdown a signed-in member or admin is refused', denied($$SELECT log_platform_revenue('marketplace_commission', 999999)$$, 'permission denied'));
RESET ROLE;
BEGIN; SET LOCAL ROLE service_role;
SELECT t('L3 the server can still record entries, and a repeated event is not recorded twice',
  log_platform_revenue('sales_tax_refund', -10, NULL, NULL, '20000000-0000-4000-8000-000000000001', NULL, NULL, 'refund:re_1:tax:o1')
  = log_platform_revenue('sales_tax_refund', -10, NULL, NULL, '20000000-0000-4000-8000-000000000001', NULL, NULL, 'refund:re_1:tax:o1'));
ROLLBACK;
SELECT t('L4 ledger unchanged by these checks', ledger_fingerprint() = :'fp');
