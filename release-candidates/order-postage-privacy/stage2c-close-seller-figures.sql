-- Stage 2c (DRAFT, Jan 2 2027 — not applied, not yet rehearsed). Needs the Owner's approval: shared live database.
-- Run ONLY after (1) stage 2a is applied and (2) the seller and staff screens that read these figures through
-- order_seller_figures are published; a screen that still lists one of these columns has its whole order read refused.
-- Closes the seller's and the company's order figures to every signed-in browser (which is what keeps them from the
-- buyer: a column permission cannot tell the buyer of a row from its seller). Live updates stop carrying them too.
-- The server, scheduled jobs, the owner accounting functions and order_seller_figures keep reading them.
-- No row, row rule or trigger changes. Safe to run twice. Undo: stage2-rollback.sql.
REVOKE SELECT (commission_rate, commission_amount, seller_payout_amount, seller_processing_fee_cents, fee_absorbed_by, seller_stripe_account_id, payout_held, payout_hold_reason, payout_eligible_at, payout_paid_at, payout_paid_amount_cents, label_url, label_transaction_id, label_refund_status, label_refund_requested_at, shipping_settings_snapshot) ON public.orders FROM authenticated;

-- The Owner's address-protection switch must not hand them back, whatever its position.
CREATE OR REPLACE FUNCTION public.order_address_lock_apply() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  REVOKE SELECT ON public.orders FROM authenticated;
  GRANT SELECT (id, listing_id, buyer_id, seller_id, title, amount, ship_state, ship_country, status, tracking_number, carrier, created_at, shipped_at, delivered_at, item_image_url, stream_id, description, condition, order_group_id, payment_status, tracking_url, paid_at, quantity, payment_failure_count, payment_failed_at, payment_retry_deadline, stripe_payment_intent_id, stripe_charge_id, refunded_amount, refunded_at, idempotency_key, auction_number, shipment_verified_at, shipment_verification_code, shipping_due_at, is_late_shipment, last_ship_reminder_at, ship_reminder_count, is_giveaway, prep_status, packed_at, ready_at, dropoff_scanned_at, shipping_amount, fee_index, platform_fee_cents, processing_fee_cents, buyer_processing_fee_cents, fee_split_mode, tax_cents, taxable_subtotal_cents, tax_rate_bps, tax_jurisdiction, tax_provider, tax_country, tax_state, final_charged_total_cents, refunded_tax_cents, tax_reconciliation_status, tax_reconciliation_details, order_number, shipping_status, label_purchased_at, first_scan_at, lost_marked_at, insurance_status, insurance_provider, insurance_coverage_cents, insurance_fee_cents, insurance_paid_by, insurance_purchased_at, insurance_provider_ref, insurance_added_post_purchase, carrier_delivered_at, parcel_weight_oz, parcel_dims, signature_required, signature_waived, shipment_insured_cents, ship_address_validated_at, delivery_choice, envelope_mailed_at, buyer_received_at, auction_round, vault_offer_id, company_retail) ON public.orders TO authenticated;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.order_address_lock_release() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols FROM pg_attribute
  WHERE attrelid = 'public.orders'::regclass AND attnum > 0 AND NOT attisdropped
    AND attname NOT IN ('commission_rate', 'commission_amount', 'seller_payout_amount', 'seller_processing_fee_cents', 'fee_absorbed_by', 'seller_stripe_account_id', 'payout_held', 'payout_hold_reason', 'payout_eligible_at', 'payout_paid_at', 'payout_paid_amount_cents', 'label_url', 'label_transaction_id', 'label_refund_status', 'label_refund_requested_at', 'shipping_settings_snapshot', 'label_cost_cents', 'shipping_margin_cents');
  REVOKE SELECT ON public.orders FROM authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.orders TO authenticated', cols);
  RETURN true;
END $$;
