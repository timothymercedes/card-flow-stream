ALTER TABLE public.orders ADD CONSTRAINT orders_fee_absorbed_by_check CHECK ((fee_absorbed_by = ANY (ARRAY['buyer'::text, 'seller'::text])));
ALTER TABLE public.orders ADD CONSTRAINT orders_fee_split_mode_check CHECK (((fee_split_mode IS NULL) OR (fee_split_mode = ANY (ARRAY['buyer'::text, 'split'::text, 'seller_absorbed'::text]))));
ALTER TABLE public.orders ADD CONSTRAINT orders_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD CONSTRAINT orders_quantity_positive CHECK ((quantity >= 1));
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text])));
CREATE TRIGGER a_orders_seller_outcome_guard BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_seller_outcome_guard();
CREATE TRIGGER break_slots_settle_on_payment AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION break_slots_settle_on_payment();
CREATE TRIGGER orders_release_commission_on_delete AFTER DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION release_commission_on_order_delete();
CREATE TRIGGER orders_return_intro_promo AFTER UPDATE OF payment_status, refunded_at, status ON public.orders FOR EACH ROW EXECUTE FUNCTION return_intro_promo_allowance();
CREATE TRIGGER orders_shipping_snapshot_locked BEFORE UPDATE OF shipping_settings_snapshot ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_shipping_snapshot_locked();
CREATE TRIGGER orders_sync_commission_allocation AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION sync_commission_allocation_from_order();
CREATE TRIGGER queue_buy_now_settle_on_payment AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION queue_buy_now_settle_on_payment();
CREATE TRIGGER trg_apply_stream_shipping_cap BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION apply_stream_shipping_cap();
CREATE TRIGGER trg_assign_order_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION assign_order_number();
CREATE TRIGGER trg_audit_order_change AFTER INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION audit_order_payment_change();
CREATE TRIGGER trg_auto_unblock_on_order_cancel AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION auto_unblock_on_order_cancel();
CREATE TRIGGER trg_bump_listing_sold_on_insert AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION bump_listing_sold_on_insert_paid();
CREATE TRIGGER trg_bump_listing_sold_on_paid AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION bump_listing_sold_on_paid();
CREATE TRIGGER trg_notify_buyer_on_prep_change AFTER UPDATE OF prep_status ON public.orders FOR EACH ROW EXECUTE FUNCTION notify_buyer_on_prep_change();
CREATE TRIGGER trg_order_status_notify AFTER UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION notify_order_status();
CREATE TRIGGER trg_orders_auction_round_guard BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_auction_round_guard();
CREATE TRIGGER trg_orders_cancel_audit AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION track_order_cancellation();
CREATE TRIGGER trg_orders_check_tracking BEFORE UPDATE OF tracking_number ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_check_tracking_number();
CREATE TRIGGER trg_orders_guard_client_insert BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_guard_client_insert();
CREATE TRIGGER trg_orders_guard_payout_fields BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_guard_payout_fields();
CREATE TRIGGER trg_orders_listing_guard BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION listing_guard_order();
CREATE TRIGGER trg_orders_payout_consistent BEFORE INSERT OR UPDATE OF payment_status, amount, shipping_amount, commission_amount, seller_payout_amount, tax_cents, tax_jurisdiction, final_charged_total_cents ON public.orders FOR EACH ROW EXECUTE FUNCTION assert_order_payout_consistent();
CREATE TRIGGER trg_orders_payout_held_protection BEFORE UPDATE OF payout_held ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_protect_payout_release();
CREATE TRIGGER trg_orders_protect_payouts AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_protect_payouts();
CREATE TRIGGER trg_orders_restrict_client_update BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_restrict_client_update();
CREATE TRIGGER trg_orders_revoke_payout_on_refund BEFORE UPDATE OF refunded_amount ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_revoke_payout_on_refund();
CREATE TRIGGER trg_orders_set_shipping_due BEFORE INSERT OR UPDATE OF payment_status, paid_at, status ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_set_shipping_due();
CREATE TRIGGER trg_orders_trusted_seller AFTER UPDATE OF shipping_status, payment_status, status, delivered_at ON public.orders FOR EACH ROW WHEN (((old.shipping_status IS DISTINCT FROM new.shipping_status) OR (old.payment_status IS DISTINCT FROM new.payment_status) OR (old.status IS DISTINCT FROM new.status) OR (old.delivered_at IS DISTINCT FROM new.delivered_at))) EXECUTE FUNCTION trg_reevaluate_trusted_seller();
CREATE TRIGGER trg_set_order_auction_number BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION set_order_auction_number();
CREATE TRIGGER trg_validate_order_inventory BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION validate_order_inventory();
CREATE TRIGGER zz_orders_snapshot_live_shipping BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_snapshot_live_shipping();
CREATE POLICY "Admins view all orders" ON public.orders AS PERMISSIVE FOR SELECT TO public USING ((has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role)));
CREATE POLICY "Buyers create orders" ON public.orders AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((auth.uid() = buyer_id) AND (COALESCE(payment_status, 'awaiting_payment'::text) = 'awaiting_payment'::text) AND (paid_at IS NULL) AND (stripe_payment_intent_id IS NULL) AND (stripe_charge_id IS NULL) AND (seller_stripe_account_id IS NULL) AND (COALESCE(amount, (0)::numeric) > (0)::numeric) AND (COALESCE(quantity, 0) > 0) AND (COALESCE(shipping_amount, (0)::numeric) >= (0)::numeric)));
CREATE POLICY "Buyers delete own unpaid orders" ON public.orders AS PERMISSIVE FOR DELETE TO authenticated USING (((auth.uid() = buyer_id) AND (payment_status = 'awaiting_payment'::text)));
CREATE POLICY "Buyers update shipping fields only" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = buyer_id)) WITH CHECK (((auth.uid() = buyer_id) AND (payment_status = ( SELECT o2.payment_status
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (NOT (paid_at IS DISTINCT FROM ( SELECT o2.paid_at
   FROM orders o2
  WHERE (o2.id = orders.id)))) AND (amount = ( SELECT o2.amount
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (seller_id = ( SELECT o2.seller_id
   FROM orders o2
  WHERE (o2.id = orders.id))) AND (status = ( SELECT o2.status
   FROM orders o2
  WHERE (o2.id = orders.id)))));
CREATE POLICY "Order participants view" ON public.orders AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = buyer_id) OR (auth.uid() = seller_id)));
CREATE POLICY "Sellers set shipment verification" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = seller_id)) WITH CHECK ((auth.uid() = seller_id));
CREATE POLICY "Sellers update orders" ON public.orders AS PERMISSIVE FOR UPDATE TO authenticated USING ((auth.uid() = seller_id)) WITH CHECK (((auth.uid() = seller_id) AND (seller_id = ( SELECT o.seller_id
   FROM orders o
  WHERE (o.id = orders.id))) AND (buyer_id = ( SELECT o.buyer_id
   FROM orders o
  WHERE (o.id = orders.id))) AND (amount = ( SELECT o.amount
   FROM orders o
  WHERE (o.id = orders.id))) AND (COALESCE(commission_rate, ('-1'::integer)::numeric) = COALESCE(( SELECT o.commission_rate
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(commission_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.commission_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(seller_payout_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.seller_payout_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(refunded_amount, ('-1'::integer)::numeric) = COALESCE(( SELECT o.refunded_amount
   FROM orders o
  WHERE (o.id = orders.id)), ('-1'::integer)::numeric)) AND (COALESCE(stripe_charge_id, ''::text) = COALESCE(( SELECT o.stripe_charge_id
   FROM orders o
  WHERE (o.id = orders.id)), ''::text)) AND (COALESCE(payment_status, ''::text) = COALESCE(( SELECT o.payment_status
   FROM orders o
  WHERE (o.id = orders.id)), ''::text))));
