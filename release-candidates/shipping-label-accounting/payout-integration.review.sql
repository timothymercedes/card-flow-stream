CREATE OR REPLACE FUNCTION public.allocate_payout_to_orders(_user_id uuid, _amount_cents integer, _completed_at timestamp with time zone DEFAULT now())
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  remaining int := _amount_cents;
  r record;
  order_share int;
  _pct int := public.seller_release_pct(_user_id);
BEGIN
  PERFORM id FROM public.profiles WHERE id=_user_id FOR UPDATE;
  FOR r IN
    SELECT id, GREATEST(0, floor(COALESCE(seller_payout_amount,0) * _pct) - COALESCE(payout_paid_amount_cents,0) - shipping_debt_recovered_cents)::int AS owed
    FROM public.orders
    WHERE seller_id = _user_id
      AND carrier_delivered_at IS NOT NULL
      AND payout_eligible_at <= now()
      AND payout_paid_at IS NULL
      AND payment_status = 'paid'
      AND COALESCE(refunded_amount,0) = 0
      AND public.order_payout_block_reason(id) IS NULL
    ORDER BY payout_eligible_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN remaining <= 0;
    CONTINUE WHEN r.owed <= 0;
    order_share := LEAST(remaining, r.owed);
    UPDATE public.orders SET
      payout_paid_amount_cents = COALESCE(payout_paid_amount_cents,0) + order_share,
      payout_paid_at = CASE WHEN COALESCE(payout_paid_amount_cents,0) + order_share >= COALESCE(seller_payout_amount,0)*100
                            THEN _completed_at ELSE payout_paid_at END
    WHERE id = r.id;
    INSERT INTO public.payout_ledger_events(seller_id, order_id, event, amount_cents, reason, details)
    VALUES (_user_id, r.id, 'payout_allocated', order_share, 'payout_completed', jsonb_build_object('release_pct', _pct));
    remaining := remaining - order_share;
  END LOOP;
END $function$;
CREATE OR REPLACE VIEW public.v_seller_available_balance AS
SELECT seller_id,
 COALESCE(sum(GREATEST(0::numeric,floor(COALESCE(seller_payout_amount,0)*seller_release_pct(seller_id))-COALESCE(payout_paid_amount_cents,0)-shipping_debt_recovered_cents)),0)::bigint AS available_cents,
 count(*) AS eligible_orders
FROM orders o WHERE payment_status='paid' AND COALESCE(refunded_amount,0)=0 AND carrier_delivered_at IS NOT NULL
 AND payout_eligible_at IS NOT NULL AND payout_eligible_at<=now() AND payout_paid_at IS NULL AND order_payout_block_reason(id) IS NULL GROUP BY seller_id;
CREATE OR REPLACE FUNCTION public.seller_payout_breakdown(_seller uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH pct AS(SELECT seller_release_pct(_seller) AS p), rows AS(
 SELECT o.id,o.title,o.carrier_delivered_at,o.payout_eligible_at,round(COALESCE(o.seller_payout_amount,0)*100)::bigint AS payout_cents,
 COALESCE(o.payout_paid_amount_cents,0)::bigint AS paid_cents,o.shipping_debt_recovered_cents AS recovered_cents,order_payout_block_reason(o.id) AS block
 FROM orders o WHERE seller_id=_seller AND payment_status='paid' AND COALESCE(refunded_amount,0)=0), c AS(
 SELECT r.*,CASE WHEN block IS NULL AND carrier_delivered_at IS NOT NULL AND payout_eligible_at<=now() THEN GREATEST(0,floor(payout_cents*(SELECT p FROM pct)/100.0)::bigint-paid_cents-recovered_cents) ELSE 0 END AS available,
 CASE WHEN block IS NOT NULL THEN GREATEST(0,payout_cents-paid_cents-recovered_cents) ELSE 0 END AS held FROM rows r)
 SELECT jsonb_build_object('release_pct',(SELECT p FROM pct),'total_earnings_cents',COALESCE((SELECT sum(payout_cents-recovered_cents) FROM c),0),
 'paid_out_cents',COALESCE((SELECT sum(paid_cents) FROM c),0),'shipping_recovered_cents',COALESCE((SELECT sum(recovered_cents) FROM c),0),
 'available_cents',COALESCE((SELECT sum(available) FROM c),0),'on_hold_cents',COALESCE((SELECT sum(held) FROM c),0),
 'pending_cents',COALESCE((SELECT sum(GREATEST(0,payout_cents-paid_cents-recovered_cents)-available-held) FROM c),0),
 'countdowns',COALESCE((SELECT jsonb_agg(jsonb_build_object('order_id',id,'title',title,'release_at',payout_eligible_at,'amount_cents',GREATEST(0,floor(payout_cents*(SELECT p FROM pct)/100.0)::bigint-paid_cents-recovered_cents)) ORDER BY payout_eligible_at)
 FROM c WHERE block IS NULL AND carrier_delivered_at IS NOT NULL AND payout_eligible_at>now()),'[]'::jsonb),
 'holds',COALESCE((SELECT jsonb_agg(jsonb_build_object('order_id',id,'title',title,'reason',block,'amount_cents',held)) FROM c WHERE block IS NOT NULL AND held>0),'[]'::jsonb))
$$;
