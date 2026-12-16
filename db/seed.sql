-- Example data for drafts: the PB Bazaar Direct store, its Shopify supplier, the default pricing rule and ONE published
-- catalog product (catalog data only, no people). Lets PB Bazaar checkout be tested in a draft; stock and price are
-- re-read from the supplier at checkout, and no supplier order is ever placed.
INSERT INTO public.bazaar_stores (id, slug, name, store_type, owner_id, status, verification_status, published_at)
VALUES ('4ccafe7f-68a3-4d2c-afb5-97f2671c6207', 'pb-bazaar-direct', 'PB Bazaar Direct', 'pb_owned', '00000000-0000-4000-8000-0000000000b1', 'active', 'verified', now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.bazaar_suppliers (id, kind, name, notes, status, is_demo, delivery_min_days, delivery_max_days, stale_after_hours)
VALUES ('bb59f053-930d-4a32-b08c-968f2b6f43e7', 'other', 'Shopify', 'Private Shopify catalog feed; manual fulfillment approval', 'connected', false, 3, 10, 24)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.bazaar_pricing_rules (id, scope, markup_percent, markup_fixed_cents, fee_percent, fee_fixed_cents, min_margin_percent, min_profit_cents, other_cost_cents, shipping_cost_cents, round_to_cents)
VALUES ('7046a725-5da0-4059-9762-24cba041fc91', 'default', 40, 0, 2.9, 30, 15, 200, 0, 0, 1)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.bazaar_products (id, store_id, title, brand, department, subcategory, condition, images, status, specifications, published_at)
VALUES ('8911c938-6abb-4d76-a780-ca95c8cda7e8', '4ccafe7f-68a3-4d2c-afb5-97f2671c6207', 'Elk Antler Dog Chews | All-Natural Whole and Split Elk Antler Chews for Dogs', 'Farm To Pet', 'Home', 'Antler Dog Chew', 'new',
  ARRAY['https://cdn.shopify.com/s/files/1/1020/2932/8695/files/Farm_to_Pet_Organic_Dog_Chew_Non_Splintering_Dog_Bone_Elk_Antler_General.png?v=1794841646'], 'published', '{}'::jsonb, now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.bazaar_product_variants (id, product_id, sku, options, quantity, is_active, price_cents)
VALUES ('6113c38e-5e52-4333-a4a6-42da8e5c693f', '8911c938-6abb-4d76-a780-ca95c8cda7e8', 'shopify:53636057071927', '{"Cut": "Split", "Size": "Small (1-15 LBS)"}'::jsonb, 213, true, 1880)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.bazaar_supplier_product_links (id, product_id, variant_id, supplier_id, supplier_sku, supplier_item_ref, supplier_cost_cents, supplier_stock, computed_price_cents, margin_cents, currency, review_status, sync_status, last_synced_at, below_floor)
VALUES ('84887778-a148-4fe2-8c5e-7d592d1fed3a', '8911c938-6abb-4d76-a780-ca95c8cda7e8', '6113c38e-5e52-4333-a4a6-42da8e5c693f', 'bb59f053-930d-4a32-b08c-968f2b6f43e7', 'ANTELKSPLS#53636057071927', '11091218759991', 1495, 213, 1880, 300, 'USD', 'approved', 'ok', now(), false)
ON CONFLICT (id) DO NOTHING;

-- Drafts have their own data, so test payments may be written to the revenue record here (never in the app itself).
INSERT INTO public.test_ledger_settings (id, record_test_payments) VALUES (true, true) ON CONFLICT (id) DO NOTHING;

-- One-row settings the app expects. A copy starts with the app's structure but none of its data, so without these rows
-- private calling runs with no limits, staff idle tracking has no thresholds and boosts have no settings.
-- Values are each feature's own defaults (the Owner's approved starting values); no people or orders belong here.
INSERT INTO public.private_call_settings (id) SELECT true WHERE NOT EXISTS (SELECT 1 FROM public.private_call_settings);
INSERT INTO public.staff_time_activity_settings (idle_seconds, away_seconds, reminder_seconds) SELECT 300, 900, 1800 WHERE NOT EXISTS (SELECT 1 FROM public.staff_time_activity_settings);
INSERT INTO public.staff_time_idle_settings (threshold_seconds) SELECT 180 WHERE NOT EXISTS (SELECT 1 FROM public.staff_time_idle_settings);
INSERT INTO public.live_show_boost_settings (id) SELECT true WHERE NOT EXISTS (SELECT 1 FROM public.live_show_boost_settings);
INSERT INTO public.listing_boost_settings (id) SELECT true WHERE NOT EXISTS (SELECT 1 FROM public.listing_boost_settings);
INSERT INTO public.chat_group_config SELECT FROM (SELECT 1) one WHERE NOT EXISTS (SELECT 1 FROM public.chat_group_config);
INSERT INTO public.live_checkout_settings (id, enabled) VALUES (true, true) ON CONFLICT (id) DO UPDATE SET enabled = true;
-- Drafts run the updated screens, so the buyer-address protection is on from the start.
SELECT public.order_address_lock_apply();
