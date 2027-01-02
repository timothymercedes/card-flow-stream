-- Stage 2a (DRAFT, Jan 2 2027 — not applied, not yet rehearsed). Additive only: one new read step, nothing revoked.
-- Sellers and unlocked Owner/Admin staff get the seller's and the company's order figures through this step, so the
-- columns can later be closed to every browser (stage 2c) without taking them from the people entitled to them.
-- The rule repeats the two row rules on orders as they are live today: the seller of the order with an active
-- security session, or an Owner/Administrator whose staff code is unlocked. A buyer gets no row.
-- Undo: stage2-rollback.sql. Changes no row and no existing permission.
CREATE OR REPLACE FUNCTION public.order_seller_figures(_order_ids uuid[])
RETURNS TABLE (order_id uuid, figures jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT o.id, jsonb_build_object(
    'commission_rate', o.commission_rate, 'commission_amount', o.commission_amount,
    'seller_payout_amount', o.seller_payout_amount, 'seller_processing_fee_cents', o.seller_processing_fee_cents,
    'fee_absorbed_by', o.fee_absorbed_by, 'seller_stripe_account_id', o.seller_stripe_account_id,
    'payout_held', o.payout_held, 'payout_hold_reason', o.payout_hold_reason, 'payout_eligible_at', o.payout_eligible_at,
    'payout_paid_at', o.payout_paid_at, 'payout_paid_amount_cents', o.payout_paid_amount_cents,
    'label_url', o.label_url, 'label_transaction_id', o.label_transaction_id, 'label_refund_status', o.label_refund_status,
    'label_refund_requested_at', o.label_refund_requested_at, 'shipping_settings_snapshot', o.shipping_settings_snapshot)
  FROM public.orders o
  WHERE o.id = ANY (_order_ids) AND auth.uid() IS NOT NULL AND (
    (o.seller_id = auth.uid() AND public.security_actor_active())
    OR ((public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role)) AND public.staff_code_unlocked()))
$$;
REVOKE ALL ON FUNCTION public.order_seller_figures(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_seller_figures(uuid[]) TO authenticated, service_role;
