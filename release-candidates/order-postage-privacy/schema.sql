-- Order postage privacy (Jan 2 2027). Needs the Owner's approval: shared live database.
-- Run ONLY after the screens that no longer list these two columns are published (version after 478427c4):
-- a screen that still lists them has its whole order read refused once this runs.
--
-- 1. Signed-in members (buyers, sellers, staff browsers) can no longer read what a label cost or the shipping margin
--    from orders, whatever the values are.
-- 2. The Owner's address-protection switch (Launch Readiness) keeps it that way: switching the protection on no longer
--    hands the two columns back, and switching it off reopens every column EXCEPT these two.
-- No row, row rule, trigger or other column is touched; who may run the two switch steps is unchanged (server only).
-- The server, scheduled jobs and the owner accounting functions keep reading both. Safe to run twice.
-- Undo with rollback.sql.
REVOKE SELECT (label_cost_cents, shipping_margin_cents) ON public.orders FROM authenticated;

CREATE OR REPLACE FUNCTION public.order_address_lock_apply() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  REVOKE SELECT ON public.orders FROM authenticated;
  GRANT SELECT (id, listing_id, buyer_id, seller_id, title, amount, ship_state, ship_country, status, tracking_number, carrier, created_at, shipped_at, delivered_at, item_image_url, stream_id, description, commission_rate, condition, order_group_id, payment_status, tracking_url, paid_at, seller_stripe_account_id, commission_amount, seller_payout_amount, quantity, payment_failure_count, payment_failed_at, payment_retry_deadline, stripe_payment_intent_id, stripe_charge_id, refunded_amount, refunded_at, idempotency_key, auction_number, shipment_verified_at, shipment_verification_code, shipping_due_at, is_late_shipment, last_ship_reminder_at, ship_reminder_count, payout_held, label_url, is_giveaway, prep_status, packed_at, ready_at, dropoff_scanned_at, shipping_amount, fee_index, fee_absorbed_by, platform_fee_cents, processing_fee_cents, buyer_processing_fee_cents, seller_processing_fee_cents, fee_split_mode, tax_cents, taxable_subtotal_cents, tax_rate_bps, tax_jurisdiction, tax_provider, tax_country, tax_state, final_charged_total_cents, refunded_tax_cents, tax_reconciliation_status, tax_reconciliation_details, order_number, shipping_status, label_purchased_at, first_scan_at, payout_eligible_at, lost_marked_at, payout_paid_at, payout_paid_amount_cents, insurance_status, insurance_provider, insurance_coverage_cents, insurance_fee_cents, insurance_paid_by, insurance_purchased_at, insurance_provider_ref, insurance_added_post_purchase, carrier_delivered_at, payout_hold_reason, label_transaction_id, label_refund_status, label_refund_requested_at, parcel_weight_oz, parcel_dims, signature_required, signature_waived, shipment_insured_cents, ship_address_validated_at, delivery_choice, envelope_mailed_at, buyer_received_at, shipping_settings_snapshot, auction_round, vault_offer_id, company_retail) ON public.orders TO authenticated;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.order_address_lock_release() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped
    AND attname NOT IN ('label_cost_cents', 'shipping_margin_cents');
  REVOKE SELECT ON public.orders FROM authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.orders TO authenticated', cols);
  RETURN true;
END $$;
