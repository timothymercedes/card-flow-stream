-- UNAPPLIED REVIEW ONLY. Requires approved 0072 -> 0074. No rollout implied.
BEGIN;
DO $preflight$
DECLARE r record;
BEGIN
  IF to_regprocedure('public.security_actor_active()') IS NULL
    OR to_regprocedure('public.security_current_staff(public.app_role[])') IS NULL
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='stream_moderators' AND column_name='grant_source') THEN
    RAISE EXCEPTION 'Apply reviewed 0072 and 0074 prerequisites first';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('stripe_accounts','seller_id'),('stripe_accounts','stripe_account_id'),
    ('buyer_payment_methods','user_id'),('buyer_payment_methods','stripe_customer_id'),('buyer_payment_methods','stripe_payment_method_id'),
    ('bazaar_products','status'),('bazaar_products','store_id'),('bazaar_product_variants','product_id'),
    ('bazaar_stores','owner_id'),('bazaar_stores','status'),
    ('break_slots','order_id'),('break_slots','buyer_id'),('break_slots','slot_number'),('break_slots','amount'),
    ('orders','buyer_id'),('orders','seller_id'),('orders','payment_status'),('orders','paid_at'),
    ('orders','stream_id'),('orders','amount'),('orders','status'),('orders','title'),('orders','description'),('orders','item_image_url'),
    ('orders','ship_name'),('orders','ship_address'),('orders','ship_city'),('orders','ship_state'),('orders','ship_zip'),('orders','ship_country'),
    ('profiles','username'),('profiles','full_name'),('profiles','address_line1'),('profiles','address_city'),('profiles','address_state'),('profiles','address_zip'),('profiles','address_country'),
    ('live_streams','status'),('live_streams','mode'),('live_streams','stream_type'),('live_streams','break_mode'),('live_streams','title'),
    ('live_streams','break_slot_prefix'),('live_streams','break_characters'),('live_streams','item_image_url'),('live_streams','thumbnail_url'),
    ('live_streams','break_slot_count'),('live_streams','break_slot_price'),('live_streams','break_wheel_spinning'),('live_streams','break_wheel_target_slot')) AS required(tbl,col)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=r.tbl AND column_name=r.col) THEN
      RAISE EXCEPTION 'Missing lockdown prerequisite column';
    END IF;
  END LOOP;
  IF to_regprocedure('public.claim_break_slots(uuid,integer[])') IS NULL
    OR to_regprocedure('public.bazaar_store_role_in(uuid,uuid,text[])') IS NULL THEN
    RAISE EXCEPTION 'Missing lockdown prerequisite function';
  END IF;
  IF (SELECT proowner FROM pg_proc WHERE oid='public.claim_break_slots(uuid,integer[])'::regprocedure)
    IS DISTINCT FROM (SELECT relowner FROM pg_class WHERE oid='public.break_slots'::regclass) THEN
    RAISE EXCEPTION 'Break function and table ownership need separate review';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Protected media must use authorization proxy' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Restrictive private-media byte proxy must remain enforced';
  END IF;
  -- Never repair/delete historical orders or grant extra entitlement by guessing.
  -- Historical slots whose order_id resolves to no order are preserved untouched and
  -- excluded here; every order-linked slot must still match buyer/stream/seller.
  IF EXISTS (SELECT 1 FROM public.break_slots b JOIN public.orders o ON o.id=b.order_id
    LEFT JOIN public.live_streams s ON s.id=b.stream_id
    WHERE b.slot_number IS NOT NULL AND (s.id IS NULL OR o.buyer_id IS DISTINCT FROM b.buyer_id
      OR o.stream_id IS DISTINCT FROM b.stream_id OR o.seller_id IS DISTINCT FROM s.seller_id)) THEN
    RAISE EXCEPTION 'Historical break ownership needs separate review';
  END IF;
  IF EXISTS (SELECT 1 FROM public.break_slots WHERE slot_number IS NOT NULL GROUP BY stream_id,slot_number HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Historical duplicate slots need separate review';
  END IF;
  IF EXISTS (SELECT 1 FROM public.break_slots b JOIN public.orders o ON o.id=b.order_id
    WHERE b.slot_number IS NOT NULL GROUP BY o.id,o.amount
    HAVING sum(b.amount) IS DISTINCT FROM o.amount OR count(*)>10) THEN
    RAISE EXCEPTION 'Historical break amounts and slot limits need separate review';
  END IF;
END;
$preflight$;

-- Provider IDs/payment status are server-managed, never editable account settings.
DO $financial$
DECLARE t text; operation text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stripe_accounts','buyer_payment_methods'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE INSERT,UPDATE,DELETE ON public.%I FROM PUBLIC,anon,authenticated',t);
    SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid=('public.'||t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE INSERT (%s), UPDATE (%s) ON public.%I FROM PUBLIC,anon,authenticated',cols,cols,t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
    FOREACH operation IN ARRAY ARRAY['INSERT','UPDATE','DELETE'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I','Financial identity server only '||operation,t);
      IF operation='INSERT' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false)','Financial identity server only '||operation,t);
      ELSIF operation='UPDATE' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false)','Financial identity server only '||operation,t);
      ELSE
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(false)','Financial identity server only '||operation,t);
      END IF;
    END LOOP;
  END LOOP;
END;
$financial$;

-- Final request supersedes public draft teasers; actual store owners/store admins
-- and current platform admins retain draft review. Published catalog stays public.
-- Anon evaluation must not call the authenticated-only actor helper.
-- CASE avoids execution of permission-restricted helpers for guests.
CREATE OR REPLACE FUNCTION public.security_catalog_visible(_store uuid,_status text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE WHEN _status='published' AND EXISTS(SELECT 1 FROM public.bazaar_stores s WHERE s.id=_store AND s.status='active') THEN true
    WHEN auth.uid() IS NULL THEN false
    ELSE public.security_actor_active() AND (public.security_current_staff(ARRAY['owner','admin']::public.app_role[])
      OR EXISTS(SELECT 1 FROM public.bazaar_stores s WHERE s.id=_store AND s.owner_id=auth.uid())
      OR public.bazaar_store_role_in(_store,auth.uid(),ARRAY['owner','admin','catalog','fulfillment','viewer'])) END;
$$;
REVOKE ALL ON FUNCTION public.security_catalog_visible(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.security_catalog_visible(uuid,text) TO anon,authenticated,service_role;
DROP POLICY IF EXISTS "Catalog publication AND owner boundary" ON public.bazaar_products;
CREATE POLICY "Catalog publication AND owner boundary" ON public.bazaar_products AS RESTRICTIVE FOR SELECT TO PUBLIC
USING(public.security_catalog_visible(store_id,status));
DROP POLICY IF EXISTS "Variant parent publication AND owner boundary" ON public.bazaar_product_variants;
CREATE POLICY "Variant parent publication AND owner boundary" ON public.bazaar_product_variants AS RESTRICTIVE FOR SELECT TO PUBLIC
USING(EXISTS(SELECT 1 FROM public.bazaar_products p WHERE p.id=product_id AND public.security_catalog_visible(p.store_id,p.status)));

-- Paid orders cannot be replayed to add slots. Reservation RPC creates a NEW
-- awaiting-payment order for its exact immutable slot set; payment remains checkout-derived.
REVOKE INSERT ON public.break_slots FROM PUBLIC,anon,authenticated;
DO $columns$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.break_slots'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE INSERT (%s) ON public.break_slots FROM PUBLIC,anon,authenticated',cols);
END;
$columns$;
DROP POLICY IF EXISTS "Break reservations only through owner RPC" ON public.break_slots;
CREATE POLICY "Break reservations only through owner RPC" ON public.break_slots AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false);
CREATE UNIQUE INDEX IF NOT EXISTS security_break_stream_slot_unique ON public.break_slots(stream_id,slot_number) WHERE slot_number IS NOT NULL;
CREATE OR REPLACE FUNCTION public.security_break_identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' AND current_user<>(SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.break_slots'::regclass) THEN
    RAISE EXCEPTION 'Break reservations require protected RPC';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.stream_id IS DISTINCT FROM OLD.stream_id
    OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id OR NEW.slot_number IS DISTINCT FROM OLD.slot_number OR NEW.amount IS DISTINCT FROM OLD.amount) THEN
    RAISE EXCEPTION 'Break entitlement is immutable';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.security_break_identity_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS security_break_identity ON public.break_slots;
CREATE TRIGGER security_break_identity BEFORE INSERT OR UPDATE ON public.break_slots FOR EACH ROW EXECUTE FUNCTION public.security_break_identity_guard();

CREATE OR REPLACE FUNCTION public.claim_break_slots(_stream_id uuid, _slot_numbers integer[])
RETURNS TABLE(order_id uuid, claimed_count integer, total_amount numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _buyer uuid := auth.uid();
  _seller uuid;
  _stream_title text;
  _slot_count integer;
  _price numeric;
  _prefix text;
  _characters jsonb;
  _item_image text;
  _username text;
  _full_name text;
  _address text;
  _city text;
  _state text;
  _zip text;
  _country text;
  _nums integer[];
  _labels text[];
  _order_id uuid;
BEGIN
  IF NOT public.security_actor_active() THEN
    RAISE EXCEPTION 'You must be signed in to claim a character';
  END IF;

  SELECT ls.seller_id,
         ls.title,
         ls.break_slot_count,
         COALESCE(ls.break_slot_price, 10),
         ls.break_slot_prefix,
         ls.break_characters,
         COALESCE(ls.item_image_url, ls.thumbnail_url)
    INTO _seller, _stream_title, _slot_count, _price, _prefix, _characters, _item_image
  FROM public.live_streams ls
  WHERE ls.id = _stream_id
    AND ls.break_mode = 'open'
    AND ls.status = 'live' AND COALESCE(ls.mode,'') <> 'flex' AND COALESCE(ls.stream_type,'') <> 'flex'
  FOR UPDATE;

  IF _seller IS NULL THEN
    RAISE EXCEPTION 'This break is not open';
  END IF;

  IF _seller = _buyer THEN
    RAISE EXCEPTION 'Host cannot claim their own break slots';
  END IF;

  IF _price IS NULL OR _price < 0 THEN RAISE EXCEPTION 'Invalid break price'; END IF;
  IF _slot_numbers IS NULL OR cardinality(_slot_numbers) NOT BETWEEN 1 AND 10
    OR EXISTS(SELECT 1 FROM unnest(_slot_numbers) n WHERE n IS NULL OR n NOT BETWEEN 1 AND _slot_count)
    OR (SELECT count(DISTINCT n) FROM unnest(_slot_numbers) n) <> cardinality(_slot_numbers) THEN
    RAISE EXCEPTION 'Invalid slot selection';
  END IF;
  SELECT array_agg(DISTINCT n ORDER BY n)
    INTO _nums
  FROM unnest(COALESCE(_slot_numbers, ARRAY[]::integer[])) AS n
  WHERE n BETWEEN 1 AND COALESCE(_slot_count, 0);

  IF _nums IS NULL OR array_length(_nums, 1) IS NULL THEN
    RAISE EXCEPTION 'Choose at least one available character';
  END IF;

  IF array_length(_nums, 1) > 10 THEN
    RAISE EXCEPTION 'Claim up to 10 characters at a time';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.break_slots bs
    WHERE bs.stream_id = _stream_id
      AND bs.slot_number = ANY(_nums)
  ) THEN
    RAISE EXCEPTION 'One of those characters was just claimed';
  END IF;

  SELECT COALESCE(p.username, 'buyer'),
         COALESCE(p.full_name, p.username, 'Buyer'),
         COALESCE(p.address_line1, ''),
         COALESCE(p.address_city, ''),
         COALESCE(p.address_state, ''),
         COALESCE(p.address_zip, ''),
         COALESCE(p.address_country, 'US')
    INTO _username, _full_name, _address, _city, _state, _zip, _country
  FROM public.profiles p
  WHERE p.id = _buyer;

  SELECT array_agg(
           COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text)
           ORDER BY n
         )
    INTO _labels
  FROM unnest(_nums) AS n;

  INSERT INTO public.orders (
    buyer_id,
    seller_id,
    title,
    description,
    amount,
    item_image_url,
    stream_id,
    status,
    payment_status,
    paid_at,
    ship_name,
    ship_address,
    ship_city,
    ship_state,
    ship_zip,
    ship_country
  ) VALUES (
    _buyer,
    _seller,
    'Mystery Break — ' || array_length(_nums, 1)::text || ' character' || CASE WHEN array_length(_nums, 1) = 1 THEN '' ELSE 's' END,
    'Mystery Break in ' || COALESCE(_stream_title, 'live stream') || ': ' || array_to_string(_labels, ', '),
    _price * array_length(_nums, 1),
    _item_image,
    _stream_id,
    'pending',
    CASE WHEN _price * array_length(_nums,1)>0 THEN 'awaiting_payment' ELSE 'paid' END,
    CASE WHEN _price * array_length(_nums,1)>0 THEN NULL ELSE now() END,
    _full_name,
    _address,
    _city,
    _state,
    _zip,
    _country
  )
  RETURNING id INTO _order_id;

  INSERT INTO public.break_slots (
    stream_id,
    buyer_id,
    buyer_username,
    amount,
    slot_number,
    character_label,
    team_label,
    assigned_at,
    order_id
  )
  SELECT _stream_id,
         _buyer,
         _username,
         _price,
         n,
         COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text),
         COALESCE(NULLIF(_characters ->> (n - 1), ''), COALESCE(_prefix, '#') || n::text),
         now(),
         _order_id
  FROM unnest(_nums) AS n;

  IF (SELECT count(*) FROM public.break_slots b WHERE b.order_id=_order_id) <> cardinality(_nums)
    OR (SELECT sum(b.amount) FROM public.break_slots b WHERE b.order_id=_order_id) IS DISTINCT FROM _price*cardinality(_nums) THEN
    RAISE EXCEPTION 'Break entitlement reconciliation failed';
  END IF;
  order_id := _order_id;
  claimed_count := array_length(_nums, 1);
  total_amount := _price * claimed_count;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_break_slots(uuid,integer[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.claim_break_slots(uuid,integer[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_paid_break_slots(_stream_id uuid)
RETURNS SETOF public.break_slots LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT public.security_actor_active() OR NOT EXISTS(SELECT 1 FROM public.live_streams s WHERE s.id=_stream_id AND s.seller_id=auth.uid()) THEN
    RAISE EXCEPTION 'Active stream owner required';
  END IF;
  RETURN QUERY SELECT b.* FROM public.break_slots b JOIN public.orders o ON o.id=b.order_id
    JOIN public.live_streams s ON s.id=b.stream_id
    WHERE b.stream_id=_stream_id AND o.buyer_id=b.buyer_id AND o.stream_id=b.stream_id AND o.seller_id=s.seller_id
      AND o.payment_status='paid' AND o.paid_at IS NOT NULL AND o.status NOT IN ('cancelled','refunded');
END;
$$;
REVOKE ALL ON FUNCTION public.get_paid_break_slots(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_paid_break_slots(uuid) TO authenticated;

-- A forged host/browser wheel write cannot award an unpaid reservation.
CREATE OR REPLACE FUNCTION public.security_break_reveal_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.break_wheel_spinning IS TRUE AND (OLD.break_wheel_spinning IS DISTINCT FROM true
    OR NEW.break_wheel_target_slot IS DISTINCT FROM OLD.break_wheel_target_slot) THEN
    IF NOT public.security_actor_active() OR NEW.seller_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Active stream owner required'; END IF;
    IF EXISTS(SELECT 1 FROM public.break_slots b WHERE b.stream_id=NEW.id) AND NOT EXISTS(
      SELECT 1 FROM public.break_slots b JOIN public.orders o ON o.id=b.order_id
      WHERE b.stream_id=NEW.id AND b.slot_number=NEW.break_wheel_target_slot AND o.buyer_id=b.buyer_id
        AND o.stream_id=b.stream_id AND o.seller_id=NEW.seller_id AND o.payment_status='paid' AND o.paid_at IS NOT NULL
        AND o.status NOT IN ('cancelled','refunded')) THEN RAISE EXCEPTION 'Paid break entitlement required'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.security_break_reveal_guard() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS security_break_reveal ON public.live_streams;
CREATE TRIGGER security_break_reveal BEFORE UPDATE ON public.live_streams FOR EACH ROW EXECUTE FUNCTION public.security_break_reveal_guard();

DO $verify$
BEGIN
  IF has_table_privilege('authenticated','public.break_slots','INSERT') OR has_any_column_privilege('authenticated','public.break_slots','INSERT')
    OR has_table_privilege('authenticated','public.stripe_accounts','UPDATE') OR has_any_column_privilege('authenticated','public.stripe_accounts','UPDATE')
    OR has_table_privilege('authenticated','public.buyer_payment_methods','INSERT') OR has_any_column_privilege('authenticated','public.buyer_payment_methods','INSERT') THEN
    RAISE EXCEPTION 'Lockdown privilege reconciliation failed';
  END IF;
END;
$verify$;
COMMIT;
