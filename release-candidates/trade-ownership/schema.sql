-- PB Trade: when a trade is completed (both sides confirmed, no open problem), every traded item moves to
-- the other member's Vault in the same step that completes the trade. Nothing moves earlier, and a cancelled
-- trade leaves both Vaults as they were. Owner decision Dec 12 2026.
--
-- How an item moves: the original Vault item is closed (it stays in its first owner's history, unchangeable)
-- and a new private item is created for the new owner with the descriptive details only. Purchase price,
-- private values, notes on where it was bought and a grading certificate number are never carried over
-- (a certificate changes owner only through its own approved transfer).

CREATE TABLE public.vault_trade_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id uuid NOT NULL REFERENCES public.trades(id),
  trade_item_id uuid NOT NULL UNIQUE,
  source_card_id uuid NOT NULL UNIQUE,
  new_card_id uuid NOT NULL UNIQUE,
  from_owner uuid NOT NULL,
  to_owner uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vault_trade_transfers_distinct CHECK (from_owner <> to_owner));
CREATE INDEX vault_trade_transfers_trade ON public.vault_trade_transfers (trade_id);
CREATE INDEX vault_trade_transfers_to ON public.vault_trade_transfers (to_owner);
CREATE INDEX vault_trade_transfers_from ON public.vault_trade_transfers (from_owner);
REVOKE ALL ON public.vault_trade_transfers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vault_trade_transfers TO authenticated;
GRANT ALL ON public.vault_trade_transfers TO service_role;
ALTER TABLE public.vault_trade_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Traders read their own transfers" ON public.vault_trade_transfers FOR SELECT TO authenticated
  USING (from_owner = (SELECT auth.uid()) OR to_owner = (SELECT auth.uid())
         OR public.security_current_staff(ARRAY['owner','admin']::public.app_role[]) IS TRUE);

-- The record of who owned what, and where it went, can never be edited or removed, by anyone.
CREATE FUNCTION public.trade_history_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'vault_trade_transfers' THEN
    RAISE EXCEPTION 'Trade ownership history cannot be changed.' USING ERRCODE = '42501';
  ELSIF TG_TABLE_NAME = 'trade_items' THEN
    IF EXISTS (SELECT 1 FROM public.trades t WHERE t.id = OLD.trade_id AND t.status = 'completed') THEN
      RAISE EXCEPTION 'A completed trade cannot be changed.' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'trades' THEN
    IF OLD.status = 'completed' AND (TG_OP = 'DELETE' OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.from_user IS DISTINCT FROM OLD.from_user OR NEW.to_user IS DISTINCT FROM OLD.to_user
        OR NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'A completed trade cannot be changed.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER a_trade_history_immutable BEFORE UPDATE OR DELETE ON public.vault_trade_transfers FOR EACH ROW EXECUTE FUNCTION public.trade_history_immutable();
CREATE TRIGGER a_trade_history_immutable BEFORE UPDATE OR DELETE ON public.trade_items FOR EACH ROW EXECUTE FUNCTION public.trade_history_immutable();
CREATE TRIGGER a_trade_history_immutable BEFORE UPDATE OR DELETE ON public.trades FOR EACH ROW EXECUTE FUNCTION public.trade_history_immutable();

-- Moves every item of a completed trade. Internal: only the trade step calls it; browsers cannot.
-- Every check failure raises, which undoes the completion as well, so a trade is never "completed" with
-- only part of its items moved.
CREATE FUNCTION public.trade_transfer_ownership(p_trade uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE t record; i record; c public.vault_cards%ROWTYPE; new_owner uuid; cid uuid; moved integer := 0;
BEGIN
  SELECT * INTO t FROM public.trades WHERE id = p_trade FOR UPDATE;
  IF NOT FOUND OR t.status <> 'completed' THEN RAISE EXCEPTION 'Trade is not completed'; END IF;
  IF EXISTS (SELECT 1 FROM public.trade_issues WHERE trade_id = p_trade AND resolved_at IS NULL) THEN RAISE EXCEPTION 'Trade has an open problem'; END IF;
  IF EXISTS (SELECT 1 FROM public.vault_trade_transfers WHERE trade_id = p_trade) THEN RETURN 0; END IF;   -- already moved: nothing twice
  PERFORM 1 FROM public.vault_cards WHERE id IN (SELECT vault_card_id FROM public.trade_items WHERE trade_id = p_trade) ORDER BY id FOR UPDATE;
  FOR i IN SELECT * FROM public.trade_items WHERE trade_id = p_trade AND vault_card_id IS NOT NULL ORDER BY vault_card_id LOOP
    IF i.owner_id IS DISTINCT FROM (CASE WHEN i.owner_side = 'from' THEN t.from_user ELSE t.to_user END) THEN RAISE EXCEPTION 'Trade item owner does not match the trade'; END IF;
    -- each side must have confirmed receiving what the other sent
    IF (i.owner_side = 'from' AND t.to_received_at IS NULL) OR (i.owner_side = 'to' AND t.from_received_at IS NULL) THEN RAISE EXCEPTION 'Receipt is not confirmed for every item'; END IF;
    SELECT * INTO c FROM public.vault_cards WHERE id = i.vault_card_id;
    IF c.id IS NULL OR c.user_id IS DISTINCT FROM i.owner_id OR coalesce(c.is_sold, false) OR c.status <> 'available' OR c.reserved_offer_id IS NOT NULL THEN
      RAISE EXCEPTION 'Trade item is no longer with its original owner';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.trade_card_locks k WHERE k.vault_card_id = c.id AND k.trade_id = p_trade) THEN RAISE EXCEPTION 'Trade item is not reserved for this trade'; END IF;
    IF EXISTS (SELECT 1 FROM public.listings l WHERE l.vault_card_id = c.id AND l.closed_at IS NULL AND l.auction_status = 'active') THEN RAISE EXCEPTION 'Trade item is still listed'; END IF;
    new_owner := CASE WHEN i.owner_side = 'from' THEN t.to_user ELSE t.from_user END;
    INSERT INTO public.vault_cards(user_id, name, image_url, back_image_url, category, condition, description, tcg_number, tcg_set, tcg_year, language, rarity, variant,
        is_sealed, is_graded, grader, grade, card_identity_id, master_identity_id, visibility, purchase_date, purchased_from)
    VALUES (new_owner, c.name, c.image_url, c.back_image_url, c.category, c.condition, c.description, c.tcg_number, c.tcg_set, c.tcg_year, c.language, c.rarity, c.variant,
        coalesce(c.is_sealed, false), coalesce(c.is_graded, false), c.grader, c.grade, c.card_identity_id, c.master_identity_id, 'private', current_date, 'PB Trade')
    RETURNING id INTO cid;
    INSERT INTO public.vault_trade_transfers(trade_id, trade_item_id, source_card_id, new_card_id, from_owner, to_owner)
    VALUES (p_trade, i.id, c.id, cid, i.owner_id, new_owner);
    DELETE FROM public.trade_card_locks WHERE vault_card_id = c.id AND trade_id = p_trade;
    -- the original leaves its first owner's active Vault and stays as a closed, unchangeable record
    UPDATE public.vault_cards SET is_sold = true, status = 'sold', sold_at = now(), visibility = 'private', accept_trades = false,
        trade_plus_cash = false, accept_offers = false, showcase_order = NULL WHERE id = c.id;
    moved := moved + 1;
  END LOOP;
  RETURN moved;
END $$;
REVOKE ALL ON FUNCTION public.trade_transfer_ownership(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trade_action(p_trade uuid, p_action text, p_carrier text DEFAULT NULL::text, p_tracking text DEFAULT NULL::text, p_body text DEFAULT NULL::text, p_issue uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
PERFORM public.trade_transfer_ownership(p_trade);
DELETE FROM trade_card_locks WHERE trade_id=p_trade;
FOREACH u IN ARRAY ARRAY[t.from_user,t.to_user] LOOP
PERFORM grant_user_xp(u,75,'trade:completed',p_trade::text); PERFORM unlock_achievement(u,'first_trade');
IF (SELECT count(*) FROM trades WHERE status='completed' AND u IN(from_user,to_user))>=25 THEN PERFORM unlock_achievement(u,'trade_master'); END IF;
END LOOP;
ELSIF (NOT required_from OR t.from_shipped_at IS NOT NULL) AND (NOT required_to OR t.to_shipped_at IS NOT NULL) AND (required_from OR required_to) THEN UPDATE trades SET status='shipped' WHERE id=p_trade;
END IF;
ELSE RAISE EXCEPTION 'Unknown trade action'; END IF;
RETURN (SELECT status FROM trades WHERE id=p_trade);
END $function$;
