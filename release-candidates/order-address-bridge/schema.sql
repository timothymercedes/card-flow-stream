-- Release bridge for the buyer-address protection (0208). Accepting a draft changes the database BEFORE the updated
-- screens are published, and the screens published today still read addresses straight from orders. So this restores
-- today's read access at acceptance, and gives the Owner one reviewed step to switch the protection on right after the
-- updated screens are published (and one to switch it back). Nothing is deleted either way.
GRANT SELECT ON public.orders TO authenticated;

CREATE OR REPLACE FUNCTION public.order_address_lock_apply() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  REVOKE SELECT ON public.orders FROM authenticated;
  GRANT SELECT (id, listing_id, buyer_id, seller_id, title, amount, ship_state, ship_country, status, tracking_number, carrier, created_at, shipped_at, delivered_at, item_image_url, stream_id, description, commission_rate, condition, order_group_id, payment_status, tracking_url, paid_at, seller_stripe_account_id, commission_amount, seller_payout_amount, quantity, payment_failure_count, payment_failed_at, payment_retry_deadline, stripe_payment_intent_id, stripe_charge_id, refunded_amount, refunded_at, idempotency_key, auction_number, shipment_verified_at, shipment_verification_code, shipping_due_at, is_late_shipment, last_ship_reminder_at, ship_reminder_count, payout_held, label_url, is_giveaway, prep_status, packed_at, ready_at, dropoff_scanned_at, shipping_amount, fee_index, fee_absorbed_by, platform_fee_cents, processing_fee_cents, buyer_processing_fee_cents, seller_processing_fee_cents, fee_split_mode, tax_cents, taxable_subtotal_cents, tax_rate_bps, tax_jurisdiction, tax_provider, tax_country, tax_state, final_charged_total_cents, refunded_tax_cents, tax_reconciliation_status, tax_reconciliation_details, order_number, label_cost_cents, shipping_margin_cents, shipping_status, label_purchased_at, first_scan_at, payout_eligible_at, lost_marked_at, payout_paid_at, payout_paid_amount_cents, insurance_status, insurance_provider, insurance_coverage_cents, insurance_fee_cents, insurance_paid_by, insurance_purchased_at, insurance_provider_ref, insurance_added_post_purchase, carrier_delivered_at, payout_hold_reason, label_transaction_id, label_refund_status, label_refund_requested_at, parcel_weight_oz, parcel_dims, signature_required, signature_waived, shipment_insured_cents, ship_address_validated_at, delivery_choice, envelope_mailed_at, buyer_received_at, shipping_settings_snapshot, auction_round, vault_offer_id, company_retail) ON public.orders TO authenticated;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.order_address_lock_release() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  GRANT SELECT ON public.orders TO authenticated;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.order_address_lock_state() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT has_column_privilege('authenticated', 'public.orders', 'ship_address', 'SELECT');
$$;
REVOKE ALL ON FUNCTION public.order_address_lock_apply() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_address_lock_release() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_address_lock_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_address_lock_apply() TO service_role;
GRANT EXECUTE ON FUNCTION public.order_address_lock_release() TO service_role;
GRANT EXECUTE ON FUNCTION public.order_address_lock_state() TO service_role;
