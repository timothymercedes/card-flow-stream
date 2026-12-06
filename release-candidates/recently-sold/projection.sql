-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically and never imported by application code.
-- Adds ONE read-only function. It changes no table, row rule, grant or existing function.
--
-- Column names and status values below were read from the live schema (read-only) on Dec 6 2026:
--   orders.status           : pending | shipped | delivered | cancelled        (delivered = completed)
--   orders.payment_status   : awaiting_payment | paid | failed | cancelled | refunded
--   orders.shipping_status  : ... delivered | delivery_failed | returned | lost_package
--   order_cancellations.status : pending | accepted | declined | cancelled | resolved | escalated
--   bazaar_orders.status    : pending_payment | awaiting_fulfillment_approval | paid_inventory_exception |
--                             fulfillment_authorized | shipped | delivered | canceled | payment_failed | expired
--   bazaar_orders.environment : the live table only allows 'sandbox' today (test payments), so PB Bazaar
--                             contributes nothing until a real-payment environment exists.
CREATE FUNCTION public.get_public_recently_sold(_limit integer DEFAULT 12)
RETURNS TABLE (sale_ref text, title text, image_url text, sold_price_cents bigint, sold_at timestamptz,
               division text, seller_name text, seller_image_url text, purchasable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.sale_ref, x.title, x.image_url, x.sold_price_cents, x.sold_at, x.division, x.seller_name, x.seller_image_url, false
  FROM (
    -- Marketplace, PB Store and Live sales (one shared orders table; division comes from the listing or show)
    SELECT substr(encode(sha256(convert_to('recently-sold:o:' || o.id::text, 'UTF8')), 'hex'), 1, 20) AS sale_ref,
           left(o.title, 120) AS title,
           CASE WHEN o.item_image_url ~ '^https://' THEN o.item_image_url END AS image_url,
           round(o.amount * 100)::bigint AS sold_price_cents,           -- item price only: no shipping, tax or fees
           date_trunc('hour', o.paid_at) AS sold_at,                     -- hour precision only
           CASE WHEN o.stream_id IS NOT NULL THEN 'live' WHEN l.channel = 'pb_store' THEN 'pb_store' ELSE 'marketplace' END AS division,
           left(coalesce(nullif(btrim(p.shop_name), ''), p.username), 60) AS seller_name,
           CASE WHEN p.avatar_url ~ '^https://' THEN p.avatar_url END AS seller_image_url
    FROM public.orders o
    JOIN public.profiles p ON p.id = o.seller_id
    LEFT JOIN public.listings l ON l.id = o.listing_id
    LEFT JOIN public.live_streams s ON s.id = o.stream_id
    WHERE o.status = 'delivered'                                         -- completed
      AND o.payment_status = 'paid' AND o.paid_at IS NOT NULL            -- verified paid
      AND coalesce(o.carrier_delivered_at, o.delivered_at, o.buyer_received_at) IS NOT NULL
      AND o.shipping_status NOT IN ('delivery_failed', 'returned', 'lost_package') AND o.lost_marked_at IS NULL
      AND coalesce(o.refunded_amount, 0) = 0 AND o.refunded_at IS NULL AND o.refunded_tax_cents = 0
      AND o.insurance_status IN ('none', 'active')                       -- no loss or damage claim
      AND NOT o.is_giveaway AND o.amount > 0
      AND (o.listing_id IS NOT NULL OR o.stream_id IS NOT NULL)
      AND (o.listing_id IS NULL OR (l.id IS NOT NULL AND NOT l.is_demo AND l.visibility = 'public' AND l.channel IN ('marketplace', 'pb_store')))
      AND (o.stream_id IS NULL OR (s.id IS NOT NULL AND NOT s.is_private AND NOT s.is_demo))
      AND NOT p.is_demo AND NOT public.is_user_suspended(o.seller_id)
      AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id OR d.rebook_order_id = o.id)       -- any dispute, ever
      AND NOT EXISTS (SELECT 1 FROM public.order_cancellations c WHERE c.order_id = o.id)                         -- any cancellation request, ever
      AND NOT EXISTS (SELECT 1 FROM public.refund_recovery_cases r WHERE r.order_id = o.id)                       -- any refund case, ever
    UNION ALL
    -- PB Bazaar (its own order tables): real-payment environment only
    SELECT substr(encode(sha256(convert_to('recently-sold:b:' || i.id::text, 'UTF8')), 'hex'), 1, 20),
           left(i.title, 120), CASE WHEN i.image_url ~ '^https://' THEN i.image_url END,
           i.unit_price_cents::bigint, date_trunc('hour', b.paid_at), 'bazaar',
           left(st.name, 60), CASE WHEN st.logo_url ~ '^https://' THEN st.logo_url END
    FROM public.bazaar_orders b
    JOIN public.bazaar_order_items i ON i.order_id = b.id
    JOIN public.bazaar_stores st ON st.id = b.store_id
    JOIN public.bazaar_products pr ON pr.id = i.product_id
    WHERE b.environment = 'live' AND b.status = 'delivered' AND b.paid_at IS NOT NULL AND b.total_cents > 0
      AND st.status = 'active' AND pr.status = 'published'
  ) x
  ORDER BY x.sold_at DESC, x.sale_ref
  LIMIT least(greatest(coalesce(_limit, 12), 1), 24) $$;
REVOKE ALL ON FUNCTION public.get_public_recently_sold(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_recently_sold(integer) TO anon, authenticated, service_role;
