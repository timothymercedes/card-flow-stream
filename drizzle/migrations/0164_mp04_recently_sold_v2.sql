-- REVIEW CANDIDATE ONLY. Platform-wide Recently Sold (item 16), owner rules of Dec 8 2026.
-- Adds ONE read-only function. It changes no table, row rule, grant or existing function.
--  * shown as soon as the payment is captured and verified (paid, with a payment time); no wait for delivery
--  * never: unpaid, pending, failed, authorization-only, cancelled, fully refunded or reversed sales
--  * hidden while a dispute, chargeback or cancellation request is open; shown again if it closes with the payment still valid
--  * a partial refund lowers the shown price by the merchandise part of the refund
--  * price = what was actually paid for the item (an accepted $60 offer on a $100 listing shows $60), never shipping, tax or fees
--  * date = the purchase time (rounded to the hour), never the delivery date
--  * no buyer, seller-private, payment, address or Vault value detail is returned; results cannot be bought
CREATE FUNCTION public.get_public_recently_sold_v2(_limit integer DEFAULT 12, _channel text DEFAULT NULL, _category text DEFAULT NULL)
RETURNS TABLE (sale_ref text, title text, image_url text, sold_price_cents bigint, sold_at timestamptz, channel text, category text, item_condition text, purchasable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.sale_ref, x.title, x.image_url, x.sold_price_cents, x.sold_at, x.channel, x.category, x.item_condition, false
  FROM (
    SELECT substr(encode(sha256(convert_to('recently-sold:o:' || o.id::text, 'UTF8')), 'hex'), 1, 20) AS sale_ref,
           left(o.title, 120) AS title,
           CASE WHEN o.item_image_url ~ '^https://' THEN o.item_image_url END AS image_url,
           (m.item_cents - least(m.item_cents, m.refund_cents))::bigint AS sold_price_cents,
           date_trunc('hour', o.paid_at) AS sold_at,
           CASE WHEN o.stream_id IS NOT NULL THEN 'live' WHEN l.channel = 'pb_store' THEN 'pb_store'
                WHEN l.vault_card_id IS NOT NULL OR o.vault_offer_id IS NOT NULL THEN 'vault' ELSE 'marketplace' END AS channel,
           left(nullif(btrim(l.category), ''), 60) AS category,
           left(l.condition::text, 40) AS item_condition
    FROM public.orders o
    JOIN public.profiles p ON p.id = o.seller_id
    LEFT JOIN public.listings l ON l.id = o.listing_id
    LEFT JOIN public.live_streams s ON s.id = o.stream_id
    CROSS JOIN LATERAL (SELECT greatest(0, round((o.amount - coalesce(o.shipping_amount, 0)) * 100))::bigint AS item_cents,
                               greatest(0, round(coalesce(o.refunded_amount, 0) * 100) - coalesce(o.refunded_tax_cents, 0))::bigint AS refund_cents) m
    WHERE o.payment_status = 'paid' AND o.paid_at IS NOT NULL
      AND o.status <> 'cancelled'
      AND m.item_cents > m.refund_cents                                  -- fully refunded sales are gone
      AND NOT o.is_giveaway
      AND (o.listing_id IS NOT NULL OR o.stream_id IS NOT NULL OR o.vault_offer_id IS NOT NULL)
      -- a sale agreed inside a Vault is shown only when every item in it is one any visitor may see
      -- and only when the sale really completed (a payment that arrived after its hold ended is being refunded, not sold)
      AND (o.vault_offer_id IS NULL OR EXISTS (SELECT 1 FROM public.vault_offers vo WHERE vo.id = o.vault_offer_id AND vo.paid_at IS NOT NULL))
      AND (o.vault_offer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.vault_offer_items vi JOIN public.vault_cards vc ON vc.id = vi.card_id
             WHERE vi.offer_id = o.vault_offer_id AND NOT public.vault_card_visible_to(vc.user_id, vc.visibility, NULL)))
      AND (o.listing_id IS NULL OR (l.id IS NOT NULL AND NOT l.is_demo AND l.visibility = 'public' AND l.channel IN ('marketplace', 'pb_store')))
      AND (o.stream_id IS NULL OR (s.id IS NOT NULL AND NOT s.is_private AND NOT s.is_demo))
      AND NOT p.is_demo AND NOT public.is_user_suspended(o.seller_id)
      AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE (d.order_id = o.id OR d.rebook_order_id = o.id) AND (
                 d.lifecycle_status IN ('opened', 'evidence_pending', 'under_review', 'escalated')          -- open dispute: hidden for now
              OR (d.lifecycle_status IS NULL AND d.closed_at IS NULL AND d.resolved_at IS NULL)
              OR d.stripe_status IN ('needs_response', 'under_review', 'warning_needs_response', 'warning_under_review')  -- open chargeback
              OR d.stripe_status = 'lost' OR d.lifecycle_status = 'resolved_refund'))                        -- payment reversed: gone
      AND NOT EXISTS (SELECT 1 FROM public.order_cancellations c WHERE c.order_id = o.id AND c.status IN ('pending', 'escalated'))
    UNION ALL
    SELECT substr(encode(sha256(convert_to('recently-sold:b:' || i.id::text, 'UTF8')), 'hex'), 1, 20),
           left(i.title, 120), CASE WHEN i.image_url ~ '^https://' THEN i.image_url END,
           i.unit_price_cents::bigint, date_trunc('hour', b.paid_at), 'bazaar',
           left(nullif(btrim(pr.department), ''), 60), left(pr.condition, 40)
    FROM public.bazaar_orders b
    JOIN public.bazaar_order_items i ON i.order_id = b.id
    JOIN public.bazaar_stores st ON st.id = b.store_id
    JOIN public.bazaar_products pr ON pr.id = i.product_id
    WHERE b.environment = 'live' AND b.paid_at IS NOT NULL AND b.total_cents > 0      -- real payments only; test payments never
      AND b.status NOT IN ('pending_payment', 'payment_failed', 'expired', 'canceled')
      AND st.status = 'active' AND pr.status = 'published'
  ) x
  WHERE (_channel IS NULL OR x.channel = _channel)
    AND (_category IS NULL OR lower(x.category) = lower(_category))
  ORDER BY x.sold_at DESC, x.sale_ref
  LIMIT least(greatest(coalesce(_limit, 12), 1), 48) $$;
REVOKE ALL ON FUNCTION public.get_public_recently_sold_v2(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_recently_sold_v2(integer, text, text) TO anon, authenticated, service_role;
