-- UNAPPLIED REVIEW ONLY. Exact order: 0072 -> 0074 -> revised 0075 -> 0076.
-- No provider calls, bucket changes or historical record/data rewrites.
BEGIN;
DO $preflight$
DECLARE r record;
BEGIN
  IF to_regprocedure('public.security_actor_active()') IS NULL
    OR to_regprocedure('public.security_current_staff(public.app_role[])') IS NULL
    OR to_regprocedure('public.security_catalog_visible(uuid,text)') IS NULL
    OR to_regprocedure('public.get_paid_break_slots(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Apply reviewed 0072, 0074 and 0075 prerequisites first';
  END IF;
  IF to_regprocedure('public.can_view_vault_owner(uuid,uuid)') IS NULL
    OR to_regprocedure('public.can_view_vault(uuid,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Vault privacy helpers must be present';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Protected media must use authorization proxy' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Protected media read restriction must remain';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('queue_offers','buyer_id'),('queue_offers','payment_intent_id'),('queue_offers','stripe_customer_id'),('queue_offers','stripe_payment_method_id'),
    ('chat_messages','user_id'),('chat_messages','audience'),('chat_messages','stream_id'),
    ('bazaar_products','id'),('bazaar_products','images'),('bazaar_products','store_id'),('bazaar_products','status'),
    ('vault_cards','visibility'),('vault_cards','user_id'),('trades','from_user'),('trades','to_user'),
    ('trade_items','owner_id'),('trade_issues','reporter_id'),('trade_card_locks','owner_id')) AS required(tbl,col)
  LOOP
    IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=r.tbl AND column_name=r.col) THEN
      RAISE EXCEPTION 'Missing follow-up prerequisite column';
    END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bazaar_products'
    AND column_name='images' AND udt_name='_text') THEN
    RAISE EXCEPTION 'Bazaar image reference array differs from reviewed schema';
  END IF;
  -- Exact reviewed production bodies OR this same candidate on rerun. Unknown
  -- later business logic must never be overwritten by a stale security proposal.
  FOR r IN SELECT * FROM (VALUES
    ('public.trade_create(uuid,uuid[],uuid[],numeric,text,text,uuid)','f7806f590b3addb6e9b43f80008761e5','d801c92e8f196687bc401f2428a1f5c8'),
    ('public.trade_action(uuid,text,text,text,text,uuid)','d03740864462223020fead5c1a544201','3046c7d9f34a99968da26d2837d9d9d4'),
    ('public.trade_staff_action(uuid,text,uuid,text)','3bccffb7423233754ebbb1ed7b4a6425','71e27fc831ef25c8f48394d6002fe8a6')) AS expected(signature,baseline_hash,revised_hash)
  LOOP
    IF to_regprocedure(r.signature) IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc
      WHERE oid=to_regprocedure(r.signature) AND md5(prosrc) IN(r.baseline_hash,r.revised_hash)) THEN
      RAISE EXCEPTION 'Trade function differs from reviewed baseline; stop for reconciliation';
    END IF;
  END LOOP;
END;
$preflight$;

-- Ordinary callers cannot forge financial references or bypass trade workflow RPCs.
DO $writes$
DECLARE t text; operation text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['queue_offers','trades','trade_items','trade_issues','trade_card_locks'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE INSERT,UPDATE,DELETE ON public.%I FROM PUBLIC,anon,authenticated',t);
    SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid=('public.'||t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE INSERT (%s), UPDATE (%s) ON public.%I FROM PUBLIC,anon,authenticated',cols,cols,t);
    -- Existing caller read policies and grants are preserved; fixed definers and
    -- scoped server handlers already have authority to perform their own writes.
    FOREACH operation IN ARRAY ARRAY['INSERT','UPDATE','DELETE'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I','Workflow writes only '||operation,t);
      IF operation='INSERT' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false)','Workflow writes only '||operation,t);
      ELSIF operation='UPDATE' THEN
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false)','Workflow writes only '||operation,t);
      ELSE
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(false)','Workflow writes only '||operation,t);
      END IF;
    END LOOP;
  END LOOP;
END;
$writes$;

-- Preserve global staff review and add current stream-moderator access. Anonymous
-- public chat must not evaluate authenticated-only helpers.
CREATE OR REPLACE FUNCTION public.can_see_mod_chat(_stream_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN false ELSE public.security_actor_active() AND (
    public.is_stream_staff(_stream_id,auth.uid())
    OR public.security_current_staff(ARRAY['owner','admin','moderator']::public.app_role[])) END;
$$;
REVOKE ALL ON FUNCTION public.can_see_mod_chat(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_see_mod_chat(uuid) TO authenticated,service_role;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
-- Replace the exact known permissive predicate too: guest queries must never
-- evaluate a revoked authenticated-only helper on private rows they cannot see.
DROP POLICY IF EXISTS "Chat audience-scoped read" ON public.chat_messages;
CREATE POLICY "Chat audience-scoped read" ON public.chat_messages FOR SELECT TO anon,authenticated
USING(CASE WHEN audience='public' THEN true WHEN auth.uid() IS NULL THEN false ELSE public.can_see_mod_chat(stream_id) END);
DROP POLICY IF EXISTS "Chat reads require current audience" ON public.chat_messages;
CREATE POLICY "Chat reads require current audience" ON public.chat_messages AS RESTRICTIVE FOR SELECT TO PUBLIC
USING(CASE WHEN audience='public' THEN true WHEN auth.uid() IS NULL THEN false ELSE public.can_see_mod_chat(stream_id) END);
DROP POLICY IF EXISTS "Chat writes require current caller" ON public.chat_messages;
CREATE POLICY "Chat writes require current caller" ON public.chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK(user_id=auth.uid() AND public.security_actor_active() AND (audience='public'
  OR (audience IN('mods_only','host_mods') AND public.can_see_mod_chat(stream_id))));

-- Service-only association projection: no object URLs, tokens or product details
-- leave this function. Existing absolute storage URLs are matched as references,
-- not fetched capabilities. Supplier query parameters are not forwarded.
CREATE OR REPLACE FUNCTION public.security_bazaar_media_products(_store uuid,_ref text)
RETURNS TABLE(id uuid,store_id uuid,status text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (p.store_id) p.id,p.store_id,p.status FROM public.bazaar_products p
  WHERE length(_ref) BETWEEN 1 AND 1500 AND (_store IS NULL OR p.store_id=_store)
    AND EXISTS(SELECT 1 FROM unnest(coalesce(p.images,ARRAY[]::text[])) AS image(value)
      WHERE CASE WHEN _store IS NULL THEN regexp_replace(image.value,'[?#].*$','')=_ref
        ELSE regexp_replace(regexp_replace(image.value,'[?#].*$',''),
          '^https?://[^/]+/storage/v1/object/(public|sign|authenticated)/bazaar-media/','')=_ref END)
  ORDER BY p.store_id,(p.status='published') DESC NULLS LAST,p.id LIMIT 2;
$$;
REVOKE ALL ON FUNCTION public.security_bazaar_media_products(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.security_bazaar_media_products(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.trade_create(p_to uuid, p_from_cards uuid[], p_to_cards uuid[], p_cash numeric DEFAULT 0, p_direction text DEFAULT 'none'::text, p_message text DEFAULT NULL::text, p_parent uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE uid uuid:=auth.uid(); tid uuid; c record; item record; parent record;
BEGIN
IF public.security_actor_active() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Caller is not active'; END IF;
IF uid IS NULL OR p_to=uid OR p_to IS NULL THEN RAISE EXCEPTION 'Invalid trade participants'; END IF;
IF p_cash IS NULL OR p_cash<0 OR p_cash>1000000 OR p_direction IS NULL OR p_direction NOT IN('none','from_pays','to_pays') OR length(coalesce(p_message,''))>1000 OR cardinality(p_from_cards)>50 OR cardinality(p_to_cards)>50 THEN RAISE EXCEPTION 'Invalid trade offer'; END IF;
IF coalesce(cardinality(p_from_cards),0)+coalesce(cardinality(p_to_cards),0)=0 AND p_cash=0 THEN RAISE EXCEPTION 'A trade needs cards or cash'; END IF;
IF p_parent IS NOT NULL THEN SELECT * INTO parent FROM trades WHERE id=p_parent FOR UPDATE; IF NOT FOUND OR parent.to_user<>uid OR parent.from_user<>p_to OR parent.status<>'pending' THEN RAISE EXCEPTION 'Cannot counter this trade'; END IF; UPDATE trades SET status='countered' WHERE id=p_parent; DELETE FROM trade_card_locks WHERE trade_id=p_parent; END IF;
IF (SELECT count(*) FROM trades WHERE from_user=uid AND to_user=p_to AND status IN('pending','countered'))>=10 THEN RAISE EXCEPTION 'Too many open trades with this user'; END IF;
PERFORM 1 FROM vault_cards WHERE id=ANY(coalesce(p_from_cards,'{}')||coalesce(p_to_cards,'{}')) ORDER BY id FOR UPDATE;
INSERT INTO trades(from_user,to_user,cash_amount,cash_direction,message,parent_trade_id) VALUES(uid,p_to,p_cash,p_direction,p_message,p_parent) RETURNING id INTO tid;
FOR item IN SELECT x AS cid,'from' AS side FROM unnest(coalesce(p_from_cards,'{}'::uuid[])) x UNION ALL SELECT x AS cid,'to' AS side FROM unnest(coalesce(p_to_cards,'{}'::uuid[])) x LOOP
SELECT * INTO c FROM vault_cards WHERE id=item.cid;
IF NOT FOUND THEN RAISE EXCEPTION 'Card not found'; END IF;
IF (item.side='from' AND c.user_id<>uid) OR (item.side='to' AND c.user_id<>p_to) OR c.is_sold OR c.status<>'available' OR c.collection_only OR (item.side='to' AND NOT(c.accept_trades OR c.trade_plus_cash)) THEN RAISE EXCEPTION 'Card unavailable for this trade'; END IF;
IF item.side='to' AND (public.can_view_vault_owner(c.user_id,uid) IS DISTINCT FROM true OR public.can_view_vault(c.user_id,coalesce(c.visibility,'private'),uid) IS DISTINCT FROM true) THEN RAISE EXCEPTION 'Card unavailable for this trade'; END IF;
IF EXISTS(SELECT 1 FROM trade_card_locks WHERE vault_card_id=item.cid) THEN RAISE EXCEPTION 'Card locked in another trade'; END IF;
IF EXISTS(SELECT 1 FROM listings WHERE vault_card_id=item.cid AND (closed_at IS NOT NULL OR sold_count>=quantity)) THEN RAISE EXCEPTION 'Listing has already sold'; END IF;
IF EXISTS(SELECT 1 FROM listings WHERE vault_card_id=item.cid AND auction_status='active' AND (channel<>'marketplace' OR NOT accepts_trades)) THEN RAISE EXCEPTION 'Card already listed for sale'; END IF;
-- A public mixed-option listing is reserved only at acceptance, not by an unsolicited proposal.
IF NOT EXISTS(SELECT 1 FROM listings WHERE vault_card_id=item.cid AND channel='marketplace' AND accepts_trades AND closed_at IS NULL) THEN
INSERT INTO trade_card_locks VALUES(item.cid,tid,c.user_id);
END IF;
INSERT INTO trade_items(trade_id,owner_side,owner_id,vault_card_id,card_name,card_image_url,card_value) VALUES(tid,item.side,c.user_id,item.cid,c.name,c.image_url,coalesce(c.market_price,c.estimated_value,0));
END LOOP; RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.trade_create(uuid,uuid[],uuid[],numeric,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.trade_create(uuid,uuid[],uuid[],numeric,text,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.trade_action(p_trade uuid,p_action text,p_carrier text DEFAULT NULL,p_tracking text DEFAULT NULL,p_body text DEFAULT NULL,p_issue uuid DEFAULT NULL) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t record; uid uuid:=auth.uid(); mine text; other text; required_from boolean; required_to boolean; done boolean; u uuid;
BEGIN
IF public.security_actor_active() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Caller is not active'; END IF;
SELECT * INTO t FROM trades WHERE id=p_trade FOR UPDATE;
IF NOT FOUND OR uid IS NULL OR uid NOT IN(t.from_user,t.to_user) THEN RAISE EXCEPTION 'Trade not found or not allowed'; END IF;
mine:=CASE WHEN uid=t.from_user THEN 'from' ELSE 'to' END; other:=CASE WHEN mine='from' THEN 'to' ELSE 'from' END;
IF p_action='accept' THEN
IF uid<>t.to_user OR t.status<>'pending' THEN RAISE EXCEPTION 'Only recipient can accept a pending offer'; END IF;
UPDATE trades SET status='accepted' WHERE id=p_trade;
ELSIF p_action='cancel' THEN
IF t.status NOT IN('pending','accepted') OR t.from_shipped_at IS NOT NULL OR t.to_shipped_at IS NOT NULL OR EXISTS(SELECT 1 FROM trade_issues WHERE trade_id=p_trade AND resolved_at IS NULL) THEN RAISE EXCEPTION 'Cannot cancel a shipped or disputed trade'; END IF;
UPDATE trades SET status='cancelled' WHERE id=p_trade; DELETE FROM trade_card_locks WHERE trade_id=p_trade;
ELSIF p_action IN('ship','receive','issue','resolve_issue') THEN
IF t.status NOT IN('accepted','shipped','delivered') THEN
IF p_action='receive' AND t.status='completed' THEN RETURN t.status; END IF;
RAISE EXCEPTION 'Trade is not active'; END IF;
IF p_action='ship' THEN
IF NOT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side=mine) THEN RAISE EXCEPTION 'You have no cards to ship'; END IF;
IF length(trim(coalesce(p_carrier,''))) NOT BETWEEN 2 AND 80 OR length(trim(coalesce(p_tracking,''))) NOT BETWEEN 3 AND 120 THEN RAISE EXCEPTION 'Carrier and tracking number required'; END IF;
IF mine='from' THEN UPDATE trades SET from_carrier=trim(p_carrier),from_tracking=trim(p_tracking),from_shipped_at=coalesce(from_shipped_at,now()) WHERE id=p_trade AND to_received_at IS NULL; ELSE UPDATE trades SET to_carrier=trim(p_carrier),to_tracking=trim(p_tracking),to_shipped_at=coalesce(to_shipped_at,now()) WHERE id=p_trade AND from_received_at IS NULL; END IF;
IF NOT FOUND THEN RAISE EXCEPTION 'Shipment already received'; END IF;
ELSIF p_action='receive' THEN
IF NOT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side=other) OR (mine='from' AND t.to_shipped_at IS NULL) OR (mine='to' AND t.from_shipped_at IS NULL) THEN RAISE EXCEPTION 'Opposite shipment must be sent before receipt'; END IF;
IF mine='from' THEN UPDATE trades SET from_received_at=coalesce(from_received_at,now()) WHERE id=p_trade; ELSE UPDATE trades SET to_received_at=coalesce(to_received_at,now()) WHERE id=p_trade; END IF;
ELSIF p_action='issue' THEN
INSERT INTO trade_issues(trade_id,reporter_id,body) VALUES(p_trade,uid,trim(p_body));
ELSE
UPDATE trade_issues SET resolved_at=coalesce(resolved_at,now()) WHERE id=p_issue AND trade_id=p_trade AND reporter_id=uid;
IF NOT FOUND THEN RAISE EXCEPTION 'Only reporter can resolve their issue'; END IF;
END IF;
SELECT * INTO t FROM trades WHERE id=p_trade;
SELECT EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side='from'),EXISTS(SELECT 1 FROM trade_items WHERE trade_id=p_trade AND owner_side='to') INTO required_from,required_to;
done:=(NOT required_from OR t.to_received_at IS NOT NULL) AND (NOT required_to OR t.from_received_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM trade_issues WHERE trade_id=p_trade AND resolved_at IS NULL);
IF done AND (required_from OR required_to) THEN
UPDATE trades SET status='completed',completed_at=now() WHERE id=p_trade;
DELETE FROM trade_card_locks WHERE trade_id=p_trade;
FOREACH u IN ARRAY ARRAY[t.from_user,t.to_user] LOOP
PERFORM grant_user_xp(u,75,'trade:completed',p_trade::text); PERFORM unlock_achievement(u,'first_trade');
IF (SELECT count(*) FROM trades WHERE status='completed' AND u IN(from_user,to_user))>=25 THEN PERFORM unlock_achievement(u,'trade_master'); END IF;
END LOOP;
ELSIF (NOT required_from OR t.from_shipped_at IS NOT NULL) AND (NOT required_to OR t.to_shipped_at IS NOT NULL) AND (required_from OR required_to) THEN UPDATE trades SET status='shipped' WHERE id=p_trade;
END IF;
ELSE RAISE EXCEPTION 'Unknown trade action'; END IF;
RETURN (SELECT status FROM trades WHERE id=p_trade);
END $$;
REVOKE ALL ON FUNCTION public.trade_action(uuid,text,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.trade_action(uuid,text,text,text,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.trade_staff_action(p_trade uuid, p_action text, p_issue uuid DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public,pg_temp AS $$
DECLARE t record; uid uuid := auth.uid();
BEGIN
  IF public.security_current_staff(ARRAY['owner','admin']::public.app_role[]) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO t FROM trades WHERE id = p_trade FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trade not found'; END IF;
  IF p_action = 'resolve_issue' THEN
    UPDATE trade_issues SET resolved_at = now(), resolved_by = uid, resolution_note = left(trim(coalesce(p_note,'')),1000)
      WHERE id = p_issue AND trade_id = p_trade AND resolved_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Issue not open'; END IF;
  ELSIF p_action = 'cancel' THEN
    IF t.status IN ('completed','cancelled','countered') THEN RAISE EXCEPTION 'Trade already closed'; END IF;
    UPDATE trades SET status = 'cancelled' WHERE id = p_trade;
    DELETE FROM trade_card_locks WHERE trade_id = p_trade;
  ELSE RAISE EXCEPTION 'Unknown action'; END IF;
  INSERT INTO admin_action_log (admin_id, action, target_table, target_id, before_state, reason)
    VALUES (uid, 'trade_' || p_action, 'trades', p_trade, jsonb_build_object('status', t.status, 'issue', p_issue), left(p_note,1000));
  RETURN (SELECT status FROM trades WHERE id = p_trade);
END $$;
REVOKE ALL ON FUNCTION public.trade_staff_action(uuid,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.trade_staff_action(uuid,text,uuid,text) TO authenticated;
DO $verify$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['queue_offers','trades','trade_items','trade_issues','trade_card_locks'] LOOP
    IF has_table_privilege('authenticated','public.'||t,'INSERT') OR has_table_privilege('authenticated','public.'||t,'UPDATE')
      OR has_table_privilege('authenticated','public.'||t,'DELETE') OR has_any_column_privilege('authenticated','public.'||t,'INSERT')
      OR has_any_column_privilege('authenticated','public.'||t,'UPDATE') THEN RAISE EXCEPTION 'Workflow write grants did not reconcile'; END IF;
  END LOOP;
  IF has_function_privilege('anon','public.security_bazaar_media_products(uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.security_bazaar_media_products(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Association projection must remain service only';
  END IF;
END;
$verify$;
COMMIT;
